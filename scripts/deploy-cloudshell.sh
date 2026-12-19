#!/usr/bin/env bash
# Deploy Raat Basera Connect from AWS CloudShell using the pre-built package
# (Lambda code already built for python3.12 / x86_64, website already built).
#   bash scripts/deploy-cloudshell.sh you@example.com
set -euo pipefail

EMAIL="${1:-}"
STACK="${STACK:-raat-basera}"
REGION="${AWS_REGION:-ap-south-1}"
MODEL_ID="${MODEL_ID:-apac.amazon.nova-lite-v1:0}"
APP_NAME="${APP_NAME:-winter}"
cd "$(dirname "$0")/.."
export AWS_DEFAULT_REGION="$REGION"
say() { printf '\n\033[1;33m==> %s\033[0m\n' "$*"; }

say "Account"
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
echo "AWS account $ACCOUNT, region $REGION"

if [[ -n "$EMAIL" ]]; then
  say "Budget alert: email $EMAIL when spend passes \$4 of a \$5 monthly budget"
  aws budgets create-budget --account-id "$ACCOUNT" \
    --budget '{"BudgetName":"raat-basera-5usd","BudgetLimit":{"Amount":"5","Unit":"USD"},"TimeUnit":"MONTHLY","BudgetType":"COST"}' \
    --notifications-with-subscribers "[{\"Notification\":{\"NotificationType\":\"ACTUAL\",\"ComparisonOperator\":\"GREATER_THAN\",\"Threshold\":80,\"ThresholdType\":\"PERCENTAGE\"},\"Subscribers\":[{\"SubscriptionType\":\"EMAIL\",\"Address\":\"$EMAIL\"}]}]" \
    2>/dev/null && echo "budget created" || echo "budget already exists (or budgets not available) - continuing"
fi

say "Checking the Bedrock model ($MODEL_ID)"
if aws bedrock-runtime converse --model-id "$MODEL_ID" \
     --messages '[{"role":"user","content":[{"text":"Reply with the single word: ready"}]}]' \
     --inference-config '{"maxTokens":10}' --query 'output.message.content[0].text' --output text 2>/tmp/bedrock.err; then
  echo "Bedrock works."
else
  echo "Bedrock is not available yet:"; cat /tmp/bedrock.err
  echo "The app still works: triage falls back to its rule-based mode until the model is enabled."
fi

command -v sam >/dev/null || { say "Installing SAM CLI"; pip3 install --user -q aws-sam-cli; export PATH="$HOME/.local/bin:$PATH"; }
python3 -c "import boto3" 2>/dev/null || pip3 install --user -q boto3

say "Deploying the backend (about 5 minutes the first time)"
sam deploy \
  --template-file .aws-sam/build/template.yaml \
  --stack-name "$STACK" --region "$REGION" --resolve-s3 \
  --capabilities CAPABILITY_IAM CAPABILITY_AUTO_EXPAND \
  --no-confirm-changeset --no-fail-on-empty-changeset \
  --parameter-overrides "BedrockModelId=$MODEL_ID" "AlertEmail=$EMAIL"

out() { aws cloudformation describe-stacks --stack-name "$STACK" --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text; }
API=$(out ApiUrl); POOL=$(out UserPoolId); CLIENT=$(out UserPoolClientId)
echo "API: $API"

say "Loading sample shelters and risk zones for 79 cities"
python3 scripts/seed.py --stack "$STACK" --region "$REGION" --demo-history 40

say "First cold-wave check (all cities) and tonight's briefings"
aws lambda invoke --function-name "$(out ColdWaveFunctionName)" /tmp/cw.json >/dev/null && cat /tmp/cw.json; echo
aws lambda invoke --function-name "$(out BriefingFunctionName)" --invocation-type Event /dev/null >/dev/null && echo "briefing agent started"

say "Publishing the website on AWS Amplify"
printf '{"apiUrl":"%s","userPoolId":"%s","userPoolClientId":"%s"}\n' "$API" "$POOL" "$CLIENT" > frontend/dist/config.json
APP_ID=$(aws amplify list-apps --query "apps[?name=='$APP_NAME'].appId | [0]" --output text)
if [[ "$APP_ID" == "None" || -z "$APP_ID" ]]; then
  APP_ID=$(aws amplify create-app --name "$APP_NAME" --platform WEB --query app.appId --output text)
  aws amplify create-branch --app-id "$APP_ID" --branch-name main >/dev/null
fi
(cd frontend/dist && rm -f /tmp/site.zip && zip -qr /tmp/site.zip .)
read -r JOB URL < <(aws amplify create-deployment --app-id "$APP_ID" --branch-name main --query '[jobId,zipUploadUrl]' --output text)
curl -s -T /tmp/site.zip "$URL" >/dev/null
aws amplify start-deployment --app-id "$APP_ID" --branch-name main --job-id "$JOB" >/dev/null
for _ in $(seq 1 40); do
  STATUS=$(aws amplify get-job --app-id "$APP_ID" --branch-name main --job-id "$JOB" --query job.summary.status --output text)
  [[ "$STATUS" == "SUCCEED" || "$STATUS" == "FAILED" ]] && break; sleep 3
done
SITE="https://main.$APP_ID.amplifyapp.com"
echo "Amplify deployment: $STATUS"

say "End-to-end test: sending one TEST report in Delhi through the AI pipeline"
RID=$(curl -s -X POST "$API/reports" -H 'Content-Type: application/json' \
  -d '{"lat":28.6538,"lng":77.2462,"note":"TEST REPORT - budha aadmi flyover ke neeche, kambal nahi hai","uiLanguage":"hi"}' \
  | python3 -c "import sys,json;print(json.load(sys.stdin)['reportId'])")
echo "report $RID created, waiting for triage..."
for _ in $(seq 1 30); do
  T=$(curl -s "$API/track/$RID"); echo "$T" | grep -q '"triaged"' && break; sleep 3
done
echo "$T"
aws dynamodb get-item --table-name "$(out ReportsTableName)" --key "{\"reportId\":{\"S\":\"$RID\"}}" \
  --query 'Item.{urgency:urgency.N,reason:urgencyReason.S,source:triageSource.S,shelter:assignedShelterName.S,tempC:temperatureC.N}' --output table

say "DONE"
echo "Website : $SITE"
echo "API     : $API"
[[ -n "$EMAIL" ]] && echo "Check $EMAIL and CONFIRM the 'AWS Notification - Subscription Confirmation' email to get volunteer alerts."
