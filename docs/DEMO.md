# Demo video script (under 3:00)

Record the phone screen and laptop screen. Keep it calm and human. Judges see only this video.

**Before recording:** `./scripts/demo.sh coldwave-on`, run the briefing agent once, sign in as a
volunteer on the laptop, print or open one shelter QR on a second screen, clear old open reports.

| Time | Screen | Say (roughly) |
|---|---|---|
| 0:00–0:20 | News headline / photo of a cold night (your own photo, no faces) | "Every winter people die sleeping outside in the cold, often a few hundred metres from a shelter with empty beds. The problem isn't beds, it's information." |
| 0:20–0:35 | Phone: home page with the **cold-wave banner** and **impact counter** | "Raat Basera Connect lets anyone report a person in the cold in 20 seconds, with no login." |
| 0:35–1:00 | Phone: report with photo, **speak in Hindi** ("Flyover ke neeche ek budhe aadmi hain, kambal nahi hai"), Send, tracking page | "You can speak in Hindi, Tamil, Telugu or English." |
| 1:00–1:30 | Laptop: report appears; zoom into **AI badge + reason**, **blurred face**, transcript, temperature, nearest shelter. Show the SNS email arriving | "Our triage agent on Amazon Bedrock blurs faces with Rekognition, transcribes the voice with Transcribe, checks the live temperature and picks the nearest shelter with a free bed: urgency 5, elderly, 4 degrees, no blanket." |
| 1:30–1:55 | Laptop: I'll go → Picked up → **scan shelter QR** → phone tracking turns ✅, bed count drops | "The volunteer scans the QR at the shelter door. That proves the person is safe and takes the bed, atomically." |
| 1:55–2:15 | **Tonight's plan**: risk map + AI briefing | "Every evening a second agent reads the forecast, last week's hotspots and shelter capacity, and tells coordinators where to go before people freeze." |
| 2:15–2:45 | Architecture diagram (README), quick `sam deploy` clip, CloudWatch dashboard | "Fully serverless on AWS: API Gateway, Lambda, DynamoDB Streams, S3, Cognito, EventBridge, SNS, Rekognition, Transcribe and Bedrock with Strands Agents, all deployed with one SAM template." |
| 2:45–3:00 | Privacy slide + live URL | "Faces blurred, photos deleted after 7 days, no reporter data. Shelter data is sample for now; next we plug in real shelter capacity. No one should freeze tonight." |
