#!/usr/bin/env bash
# Handy switches while recording the demo video.
#   ./scripts/demo.sh coldwave-on   -> forces cold-wave mode (3 C)
#   ./scripts/demo.sh coldwave-off
#   ./scripts/demo.sh briefing      -> runs the briefing agent now
#   ./scripts/demo.sh logs          -> tail the triage agent logs
set -euo pipefail
STACK="${STACK:-raat-basera}"; REGION="${REGION:-ap-south-1}"
out() { aws cloudformation describe-stacks --stack-name "$STACK" --region "$REGION" \
  --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text; }
case "${1:-}" in
  coldwave-on)  aws lambda invoke --region "$REGION" --function-name "$(out ColdWaveFunctionName)" \
                  --cli-binary-format raw-in-base64-out --payload '{"city": "'"${CITY:-delhi}"'", "forceTempC": 3}' /dev/stdout ;;
  coldwave-off) aws lambda invoke --region "$REGION" --function-name "$(out ColdWaveFunctionName)" \
                  --cli-binary-format raw-in-base64-out --payload '{"city": "'"${CITY:-delhi}"'", "forceTempC": 15}' /dev/stdout ;;
  briefing)     aws lambda invoke --region "$REGION" --function-name "$(out BriefingFunctionName)" /dev/stdout ;;
  logs)         sam logs --stack-name "$STACK" --region "$REGION" -n TriageFunction --tail ;;
  *) echo "usage: $0 coldwave-on|coldwave-off|briefing|logs"; exit 1 ;;
esac
echo
