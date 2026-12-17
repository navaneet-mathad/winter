#!/usr/bin/env bash
# One command: build + deploy the backend, write frontend/.env, seed sample data.
#   ./scripts/deploy.sh                 (uses defaults below)
#   ALERT_EMAIL=you@example.com ./scripts/deploy.sh
set -euo pipefail

STACK="${STACK:-raat-basera}"
REGION="${REGION:-ap-south-1}"
MODEL_ID="${MODEL_ID:-apac.amazon.nova-lite-v1:0}"
ALERT_EMAIL="${ALERT_EMAIL:-}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

echo "==> sam build"
# --use-container builds Linux wheels (Pillow, pydantic) inside Docker. Recommended on Windows / Apple Silicon.
if [[ "${USE_CONTAINER:-0}" == "1" ]]; then sam build --use-container; else sam build; fi

echo "==> sam deploy ($STACK in $REGION)"
sam deploy \
  --stack-name "$STACK" \
  --region "$REGION" \
  --resolve-s3 \
  --capabilities CAPABILITY_IAM CAPABILITY_AUTO_EXPAND \
  --no-confirm-changeset \
  --no-fail-on-empty-changeset \
  --parameter-overrides "BedrockModelId=$MODEL_ID" "AlertEmail=$ALERT_EMAIL"

out() {
  aws cloudformation describe-stacks --stack-name "$STACK" --region "$REGION" \
    --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text
}

echo "==> writing frontend/.env"
cat > frontend/.env <<EOF
VITE_API_URL=$(out ApiUrl)
VITE_USER_POOL_ID=$(out UserPoolId)
VITE_USER_POOL_CLIENT_ID=$(out UserPoolClientId)
VITE_CITY_LAT=28.6139
VITE_CITY_LNG=77.2090
EOF
cat frontend/.env

echo "==> seeding sample shelters + zones (+ demo history for the risk map)"
python3 scripts/seed.py --stack "$STACK" --region "$REGION" --demo-history 40

echo "==> first cold-wave check + first briefing"
aws lambda invoke --region "$REGION" --function-name "$(out ColdWaveFunctionName)" /dev/null >/dev/null
aws lambda invoke --region "$REGION" --function-name "$(out BriefingFunctionName)" --invocation-type Event /dev/null >/dev/null

echo
echo "Done. Next:"
echo "  cd frontend && npm install && npm run dev      # try it locally"
echo "  then host it on Amplify (see README > Host the frontend)"
[[ -n "$ALERT_EMAIL" ]] && echo "  check $ALERT_EMAIL and CONFIRM the SNS subscription email"
