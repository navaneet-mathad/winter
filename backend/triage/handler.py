"""Agent 1 - Triage.

Runs for every new report (DynamoDB Stream INSERT with status=open):
  1. Privacy first: Amazon Rekognition finds faces in the photo and we blur them.
     Only the blurred copy is kept; the raw upload is deleted.
  2. Voice notes are transcribed by Amazon Transcribe in 11 Indian languages. The reporter's
     app language is tried first, alongside Hindi and Indian English, and Transcribe picks.)
  3. A Strands agent on Amazon Bedrock looks at the blurred photo, the reporter's words
     and the live temperature (tool), picks the nearest shelter with free beds (tool),
     and returns urgency 1-5 + a one-line reason.
  4. If anything in the AI path fails, a rule-based fallback still triages the report.
  5. Volunteers are alerted through Amazon SNS.
"""
from __future__ import annotations

import io
import json
import os
import time
import urllib.parse

from boto3.dynamodb.types import TypeDeserializer
from botocore.exceptions import ClientError

from rbc_common import (
    CITY_BY_ID, client, current_temperature, log, nearest_shelters, now_iso, publish_alert,
    reports_table, scan_all, shelters_table, to_ddb,
)

# App language -> Amazon Transcribe batch language. Urdu and Assamese have no Indian batch model,
# so they fall back to the closest spoken language (Hindustani -> hi-IN, Assamese -> bn-IN).
VOICE_LANG = {"en": "en-IN", "hi": "hi-IN", "bn": "bn-IN", "mr": "mr-IN", "te": "te-IN", "ta": "ta-IN",
              "gu": "gu-IN", "kn": "kn-IN", "ml": "ml-IN", "pa": "pa-IN", "or": "or-IN",
              "ur": "hi-IN", "as": "bn-IN"}


def transcribe_languages(ui_language: str) -> list[str]:
    """Language options for identification: the reporter's own language first, then Hindi and English."""
    first = VOICE_LANG.get((ui_language or "en")[:2], "hi-IN")
    return list(dict.fromkeys([first, "hi-IN", "en-IN"]))
_deser = TypeDeserializer()
_SHELTERS: list[dict] = []  # loaded once per invocation, read by the agent's tool


# ====================================================================== entry point
def handler(event, _context):
    for record in event.get("Records", []):
        image = record.get("dynamodb", {}).get("NewImage")
        if not image:
            continue
        report = {k: _deser.deserialize(v) for k, v in image.items()}
        try:
            triage_report(report)
        except Exception as exc:  # never let one bad report block the stream
            log("triage crashed", reportId=report.get("reportId"), error=repr(exc))
    return {"ok": True}


def triage_report(report: dict) -> dict:
    global _SHELTERS
    rid = report["reportId"]
    lat, lng = float(report["lat"]), float(report["lng"])
    _SHELTERS = scan_all(shelters_table())
    updates: dict = {}

    # 1. photo -> blur faces
    photo_jpeg = None
    if report.get("photoKey"):
        try:
            photo_jpeg, faces, blurred_key = blur_faces(rid, report["photoKey"])
            updates.update({"blurredPhotoKey": blurred_key, "facesBlurred": faces})
        except Exception as exc:
            log("blur failed", reportId=rid, error=repr(exc))

    # 2. voice -> text
    if report.get("audioKey"):
        try:
            text, lang = transcribe(rid, report["audioKey"], report.get("uiLanguage", "en"))
            if text:
                updates.update({"transcript": text, "transcriptLanguage": lang})
        except Exception as exc:
            log("transcribe failed", reportId=rid, error=repr(exc))

    temperature = current_temperature(lat, lng)
    if temperature is not None:
        updates["temperatureC"] = temperature

    words = " ".join(x for x in [report.get("note", ""), updates.get("transcript", "")] if x).strip()
    candidates = nearest_shelters(lat, lng, _SHELTERS, limit=3)

    # 3. AI triage (with 4. rule-based fallback)
    decision = None
    if os.environ.get("BEDROCK_MODEL_ID"):
        try:
            decision = ai_triage(lat, lng, words, photo_jpeg, temperature)
            decision["triageSource"] = "agent"
        except Exception as exc:
            log("agent failed, using rules", reportId=rid, error=repr(exc))
    if decision is None:
        decision = rule_triage(words, temperature)
        decision["triageSource"] = "rules"

    shelter = next((c for c in candidates if c["shelterId"] == decision.get("shelterId")), None)
    shelter = shelter or (candidates[0] if candidates else None)
    updates.update({
        "urgency": int(decision["urgency"]),
        "urgencyReason": decision["reason"],
        "summary": decision.get("summary") or words[:200],
        "photoObservations": decision.get("photoObservations", ""),
        "triageSource": decision["triageSource"],
        "triagedAt": now_iso(),
        "updatedAt": now_iso(),
    })
    if shelter:
        updates.update({"assignedShelterId": shelter["shelterId"],
                        "assignedShelterName": shelter["name"],
                        "assignedShelterDistanceKm": shelter["distanceKm"]})
    save(rid, updates)

    # 5. alert volunteers
    maps = f"https://www.google.com/maps?q={lat:.5f},{lng:.5f}"
    city = CITY_BY_ID.get(report.get("city", ""), {}).get("name", "")
    publish_alert(
        f"[Urgency {updates['urgency']}/5] {city + ': ' if city else ''}person in the cold needs help",
        "\n".join([
            f"Urgency: {updates['urgency']}/5 - {updates['urgencyReason']}",
            f"Situation: {updates['summary']}",
            f"Temperature: {temperature if temperature is not None else 'unknown'} C",
            f"Location: {maps}",
            f"Nearest shelter with beds: {shelter['name']} ({shelter['distanceKm']} km)" if shelter
            else "No shelter with free beds nearby - call the helpline.",
            "Open the volunteer dashboard to accept this report.",
        ]),
    )
    log("triaged", reportId=rid, urgency=updates["urgency"], source=updates["triageSource"])
    return updates


def save(rid: str, updates: dict) -> None:
    tbl = reports_table()
    names = {f"#{k}": k for k in updates}
    values = {f":{k}": v for k, v in to_ddb(updates).items()}
    sets = ", ".join(f"#{k} = :{k}" for k in updates)
    try:  # move open -> triaged, unless a volunteer already grabbed it
        tbl.update_item(
            Key={"reportId": rid},
            UpdateExpression=f"SET {sets}, #status = :triaged",
            ConditionExpression="#status = :open",
            ExpressionAttributeNames={**names, "#status": "status"},
            ExpressionAttributeValues={**values, ":triaged": "triaged", ":open": "open"},
        )
    except ClientError as exc:
        if exc.response["Error"]["Code"] != "ConditionalCheckFailedException":
            raise
        tbl.update_item(Key={"reportId": rid}, UpdateExpression=f"SET {sets}",
                        ExpressionAttributeNames=names, ExpressionAttributeValues=values)


# ====================================================================== privacy: face blur
def blur_faces(rid: str, raw_key: str) -> tuple[bytes, int, str]:
    from PIL import Image, ImageFilter, ImageOps

    bucket = os.environ["MEDIA_BUCKET"]
    s3 = client("s3")
    raw = s3.get_object(Bucket=bucket, Key=raw_key)["Body"].read()
    img = ImageOps.exif_transpose(Image.open(io.BytesIO(raw))).convert("RGB")
    img.thumbnail((1280, 1280))

    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=88)
    faces = client("rekognition").detect_faces(Image={"Bytes": buf.getvalue()}).get("FaceDetails", [])
    w, h = img.size
    for face in faces:
        box = face["BoundingBox"]
        pad_w, pad_h = box["Width"] * 0.25, box["Height"] * 0.35
        x0 = max(0, int((box["Left"] - pad_w) * w))
        y0 = max(0, int((box["Top"] - pad_h) * h))
        x1 = min(w, int((box["Left"] + box["Width"] + pad_w) * w))
        y1 = min(h, int((box["Top"] + box["Height"] + pad_h) * h))
        if x1 <= x0 or y1 <= y0:
            continue
        region = img.crop((x0, y0, x1, y1))
        small = region.resize((max(1, (x1 - x0) // 12), max(1, (y1 - y0) // 12)))
        region = small.resize(region.size, Image.NEAREST).filter(ImageFilter.GaussianBlur(8))
        img.paste(region, (x0, y0))

    out = io.BytesIO()
    img.save(out, "JPEG", quality=85)
    jpeg = out.getvalue()
    blurred_key = f"photos/{rid}.jpg"
    s3.put_object(Bucket=bucket, Key=blurred_key, Body=jpeg, ContentType="image/jpeg")
    s3.delete_object(Bucket=bucket, Key=raw_key)  # the un-blurred original is never kept
    log("faces blurred", reportId=rid, faces=len(faces))
    return jpeg, len(faces), blurred_key


# ====================================================================== voice: Amazon Transcribe
def transcribe(rid: str, audio_key: str, ui_language: str = "en", max_wait_s: int = 100) -> tuple[str, str]:
    bucket = os.environ["MEDIA_BUCKET"]
    tr = client("transcribe")
    job = f"rbc-{rid}"
    ext = audio_key.rsplit(".", 1)[-1]
    try:
        tr.start_transcription_job(
            TranscriptionJobName=job,
            Media={"MediaFileUri": f"s3://{bucket}/{audio_key}"},
            MediaFormat=ext,
            IdentifyLanguage=True,
            LanguageOptions=transcribe_languages(ui_language),
            OutputBucketName=bucket,
            OutputKey=f"transcripts/{rid}.json",
        )
    except ClientError as exc:
        if exc.response["Error"]["Code"] != "ConflictException":  # already started on a retry
            raise
    deadline = time.time() + max_wait_s
    while time.time() < deadline:
        info = tr.get_transcription_job(TranscriptionJobName=job)["TranscriptionJob"]
        status = info["TranscriptionJobStatus"]
        if status == "COMPLETED":
            uri = info["Transcript"]["TranscriptFileUri"]
            key = urllib.parse.unquote(uri.split(f"{bucket}/", 1)[-1])
            data = json.loads(client("s3").get_object(Bucket=bucket, Key=key)["Body"].read())
            text = " ".join(t["transcript"] for t in data["results"]["transcripts"]).strip()
            return text, info.get("LanguageCode", "")
        if status == "FAILED":
            raise RuntimeError(info.get("FailureReason", "transcription failed"))
        time.sleep(3)
    raise TimeoutError("transcription took too long")


# ====================================================================== AI: Strands agent on Bedrock
SYSTEM_PROMPT = """You are the triage agent for Raat Basera Connect, a cold-wave rescue service
in India. A member of the public has reported a person who may be sleeping outside in the cold.
You receive their words (in any Indian language, or a mix such as Hinglish) and sometimes a photo in
which faces are already blurred.

Steps:
1. Call get_temperature for the report location.
2. Call find_nearest_shelters for the report location.
3. Decide urgency from 1 (low) to 5 (life-threatening). Raise urgency for: temperature at or
   below 5 C, children, elderly people, visible illness or injury, unconsciousness, wet
   clothing, no blanket or bedding, lying on bare ground. Lower it if the person appears well
   covered or already near shelter.
4. Pick the best shelter id from the tool result (nearest with free beds).

Rules: Write in simple English. Never guess identity, religion, caste or anything personal.
Describe only what helps a volunteer find and help the person. If the photo is unclear, say so.
"""


def ai_triage(lat: float, lng: float, words: str, photo_jpeg: bytes | None,
              temperature: float | None) -> dict:
    from pydantic import BaseModel, Field
    from strands import Agent, tool
    from strands.models import BedrockModel

    class TriageDecision(BaseModel):
        urgency: int = Field(ge=1, le=5, description="1 low ... 5 life-threatening")
        reason: str = Field(description="One line, max 20 words, why this urgency")
        summary: str = Field(description="One English sentence describing the situation (translate if needed)")
        photo_observations: str = Field(default="", description="What the photo shows that matters for help; empty if no photo")
        shelter_id: str = Field(description="shelterId chosen from find_nearest_shelters")

    @tool
    def get_temperature(latitude: float, longitude: float) -> dict:
        """Get the current air temperature in degrees Celsius at a location."""
        t = temperature if temperature is not None else current_temperature(latitude, longitude)
        return {"temperatureC": t, "note": "unknown" if t is None else "live from Open-Meteo"}

    @tool
    def find_nearest_shelters(latitude: float, longitude: float) -> list:
        """Find the 3 nearest night shelters that still have free beds, with distance in km."""
        return nearest_shelters(latitude, longitude, _SHELTERS, limit=3)

    agent = Agent(
        model=BedrockModel(model_id=os.environ["BEDROCK_MODEL_ID"], temperature=0.2, max_tokens=800),
        system_prompt=SYSTEM_PROMPT,
        tools=[get_temperature, find_nearest_shelters],
        callback_handler=None,
    )
    content: list[dict] = [{"text": (
        f"Report location: latitude {lat}, longitude {lng}.\n"
        f"Reporter's words: {words or '(none)'}\n"
        f"Photo attached: {'yes (faces blurred)' if photo_jpeg else 'no'}"
    )}]
    if photo_jpeg:
        content.append({"image": {"format": "jpeg", "source": {"bytes": photo_jpeg}}})

    result = agent(content, structured_output_model=TriageDecision)
    d = result.structured_output
    if d is None:
        raise RuntimeError("agent returned no structured output")
    return {"urgency": d.urgency, "reason": d.reason.strip(), "summary": d.summary.strip(),
            "photoObservations": d.photo_observations.strip(), "shelterId": d.shelter_id.strip()}


# ====================================================================== fallback rules
RISK_WORDS = {
    "child": ["child", "kid", "baby", "infant", "bachcha", "bacha", "bachche", "बच्चा", "बच्चे", "शिशु"],
    "elderly": ["old", "elderly", "aged", "budha", "buddha", "boodha", "budhi", "बूढ़", "बुजुर्ग", "बुज़ुर्ग"],
    "unwell": ["sick", "ill", "injured", "bleeding", "fever", "unconscious", "not moving", "shivering",
               "bimar", "beemar", "behosh", "बीमार", "बेहोश", "घायल", "कांप"],
    "no cover": ["no blanket", "without blanket", "no jacket", "wet", "kambal nahi", "kambal nahin",
                 "कंबल नहीं", "बिना कंबल", "गीले"],
}


def rule_triage(words: str, temperature: float | None) -> dict:
    text = words.lower()
    urgency, reasons = 2, []
    if temperature is not None and temperature <= 5:
        urgency += 2
        reasons.append(f"{temperature:.0f} C")
    elif temperature is not None and temperature <= 10:
        urgency += 1
        reasons.append(f"{temperature:.0f} C")
    for label, keys in RISK_WORDS.items():
        if any(k in text for k in keys):
            urgency += 1
            reasons.append(label)
    urgency = max(1, min(5, urgency))
    reason = ("Rule-based: " + ", ".join(reasons)) if reasons else "Rule-based: no risk signs found in report"
    return {"urgency": urgency, "reason": reason, "summary": words[:200] or "Photo-only report"}
