#!/usr/bin/env bash
# Runs the two sample graphics on AWS Lambda and saves times, cost and clips.
# Made for AWS CloudShell: it uses your console sign-in, so no access key.
# Creates one CloudFormation stack and one budget alert. Undo: bash cleanup.sh
set -euo pipefail
cd "$(dirname "$0")"
export HYPERFRAMES_NO_TELEMETRY=1 SAM_CLI_TELEMETRY=0
STACK=clipiro-graphics-test
REGION=${REGION:-ap-south-1}
MEMORY=${MEMORY:-2048}
TOOLS=${TOOLS:-/tmp/clipiro-graphics-tools}
VERSION=0.10.39
export AWS_REGION=$REGION AWS_DEFAULT_REGION=$REGION

ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
echo "Account $ACCOUNT, region $REGION"

# 1. A $5-a-month alert on Lambda and Step Functions only.
if ! aws budgets describe-budget --account-id "$ACCOUNT" --budget-name "$STACK" >/dev/null 2>&1; then
  EMAIL=${EMAIL:-}
  [ -n "$EMAIL" ] || read -rp "Email for the \$5 budget alert: " EMAIL
  aws budgets create-budget --account-id "$ACCOUNT" \
    --budget "{\"BudgetName\":\"$STACK\",\"BudgetLimit\":{\"Amount\":\"5\",\"Unit\":\"USD\"},\"TimeUnit\":\"MONTHLY\",\"BudgetType\":\"COST\",\"CostFilters\":{\"Service\":[\"AWS Lambda\",\"AWS Step Functions\"]}}" \
    --notifications-with-subscribers "[{\"Notification\":{\"NotificationType\":\"ACTUAL\",\"ComparisonOperator\":\"GREATER_THAN\",\"Threshold\":100},\"Subscribers\":[{\"SubscriptionType\":\"EMAIL\",\"Address\":\"$EMAIL\"}]}]"
  echo "Budget alert set."
fi

# 2. Tools, in /tmp (CloudShell's home folder is only 1 GB).
mkdir -p "$TOOLS"
chmod go-w ~ # HyperFrames refuses to cache its download in a group-writable home
if ! node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=19)?0:1)' 2>/dev/null; then
  N=v22.19.0; case $(uname -m) in aarch64) A=arm64 ;; *) A=x64 ;; esac
  F=node-$N-linux-$A.tar.gz
  (cd "$TOOLS" && curl -fsSLO "https://nodejs.org/dist/$N/$F" && curl -fsSL "https://nodejs.org/dist/$N/SHASUMS256.txt" | grep " $F\$" | sha256sum -c - && tar xzf "$F")
  export PATH="$TOOLS/node-$N-linux-$A/bin:$PATH"
fi
[ -d "$TOOLS/node_modules/hyperframes" ] || npm install --prefix "$TOOLS" --cache "$TOOLS/npm-cache" --no-audit --no-fund --silent "hyperframes@$VERSION" "@hyperframes/aws-lambda@$VERSION"
hf() { "$TOOLS/node_modules/.bin/hyperframes" "$@"; }

# 3. The stack. Note first whether SAM's own bucket is ours to remove later.
if ! aws cloudformation describe-stacks --stack-name aws-sam-cli-managed-default >/dev/null 2>&1; then touch .sam-bucket-is-ours; fi
if [ ! -f ".hyperframes/lambda-stack-$STACK.json" ]; then
  hf lambda deploy --stack-name="$STACK" --region="$REGION" --memory="$MEMORY" --video-arch=x86_64 --no-warm || {
    echo; echo "The deploy failed: see the error above. Run bash cleanup.sh before trying again."; exit 1; }
fi
hf_render() { # name height chunks run
  local id="$1-c$3-r$4-$(date +%s)" at=$(date +%s%3N)
  hf lambda render "projects/$1" --stack-name="$STACK" --width=1080 --height="$2" --fps=30 --format=webm --quality=standard \
    --max-parallel-chunks="$3" --execution-name="$id" --output-key="out/$id.webm" --wait --wait-interval-ms=1000 || echo "render $id failed"
  local ms=$(($(date +%s%3N) - at))
  hf lambda progress "$id" --stack-name="$STACK" --json > "results/$id.json" || true
  aws s3 cp "s3://$BUCKET/out/$id.webm" "results/$id.webm" --only-show-errors || true
  echo "{\"id\":\"$id\",\"graphic\":\"$1\",\"chunks\":$3,\"run\":$4,\"memory\":$MEMORY,\"wallMs\":$ms}" >> results/times.jsonl
}
BUCKET=$(aws cloudformation describe-stacks --stack-name "$STACK" --query "Stacks[0].Outputs[?OutputKey=='RenderBucketName'].OutputValue" --output text)
mkdir -p results

# 4. Each graphic whole and in three parts, three times (the first is cold).
for run in 1 2 3; do
  for chunks in 1 3; do
    hf_render title 640 "$chunks" "$run"
    hf_render counter 560 "$chunks" "$run"
  done
done
for f in $(aws logs describe-log-groups --log-group-name-prefix "/aws/lambda/" --query "logGroups[?contains(logGroupName,'hyperframes') || contains(logGroupName,'$STACK')].logGroupName" --output text); do
  aws logs filter-log-events --log-group-name "$f" --filter-pattern REPORT --query 'events[].message' --output text >> results/lambda-reports.txt || true
done

rm -f results.zip && zip -qr results.zip results
echo; echo "Done. Download results.zip (Actions > Download file): $PWD/results.zip"
echo "Then remove everything: bash cleanup.sh"
