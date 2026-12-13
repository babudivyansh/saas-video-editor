#!/usr/bin/env bash
# Creates or updates the graphics worker in the signed-in AWS account. Run it
# in AWS CloudShell. Safe to run again. Undo: bash destroy.sh
#   APP_USER  the IAM user the app signs in as; it is allowed to call this one function
#   EMAIL     where the $5-a-month Lambda alert goes (leave out for no alert)
set -euo pipefail
cd "$(dirname "$0")"
NAME=clipiro-graphics
export AWS_REGION=${REGION:-ap-south-1}; export AWS_DEFAULT_REGION=$AWS_REGION AWS_PAGER=""
export BUILD=${BUILD:-/tmp/clipiro-graphics-build}
APP_USER=${APP_USER:?Set APP_USER to the app\'s IAM user name}
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
ROLE=arn:aws:iam::$ACCOUNT:role/$NAME

bash build.sh

# The function's own role: write its log, nothing else.
if ! aws iam get-role --role-name $NAME >/dev/null 2>&1; then
  aws iam create-role --role-name $NAME --description "Autopilot graphics worker: logs only" --assume-role-policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}' >/dev/null
  aws iam put-role-policy --role-name $NAME --policy-name logs --policy-document "{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Allow\",\"Action\":[\"logs:CreateLogStream\",\"logs:PutLogEvents\"],\"Resource\":\"arn:aws:logs:$AWS_REGION:$ACCOUNT:log-group:/aws/lambda/$NAME:*\"}]}"
  sleep 12 # a new role takes a few seconds to be usable
fi
aws logs create-log-group --log-group-name /aws/lambda/$NAME 2>/dev/null || true
aws logs put-retention-policy --log-group-name /aws/lambda/$NAME --retention-in-days 14

# Lambda only takes a package this size from S3: a private bucket, for the upload only.
BUCKET=$NAME-upload-$ACCOUNT-$(date +%s)
aws s3 mb "s3://$BUCKET" >/dev/null
trap 'aws s3 rb "s3://$BUCKET" --force >/dev/null' EXIT
aws s3 cp "$BUILD/worker.zip" "s3://$BUCKET/worker.zip" --only-show-errors
CONFIG=(--runtime nodejs22.x --handler index.handler --role "$ROLE" --timeout 90 --description "Autopilot animated graphics (graphics-worker/)")
if aws lambda get-function --function-name $NAME >/dev/null 2>&1; then
  aws lambda update-function-code --function-name $NAME --s3-bucket "$BUCKET" --s3-key worker.zip >/dev/null
  aws lambda wait function-updated-v2 --function-name $NAME
  aws lambda update-function-configuration --function-name $NAME "${CONFIG[@]}" >/dev/null
  aws lambda wait function-updated-v2 --function-name $NAME
else
  # 3008 MB is the most a new AWS account may use.
  aws lambda create-function --function-name $NAME "${CONFIG[@]}" --memory-size 3008 --architectures x86_64 --code "S3Bucket=$BUCKET,S3Key=worker.zip" >/dev/null
  aws lambda wait function-active-v2 --function-name $NAME
fi

# The app may call this function and do nothing else with Lambda.
aws iam put-user-policy --user-name "$APP_USER" --policy-name $NAME-invoke --policy-document "{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Allow\",\"Action\":\"lambda:InvokeFunction\",\"Resource\":\"arn:aws:lambda:$AWS_REGION:$ACCOUNT:function:$NAME\"}]}"

if [ -n "${EMAIL:-}" ] && ! aws budgets describe-budget --account-id "$ACCOUNT" --budget-name $NAME >/dev/null 2>&1; then
  aws budgets create-budget --account-id "$ACCOUNT" --budget "{\"BudgetName\":\"$NAME\",\"BudgetLimit\":{\"Amount\":\"5\",\"Unit\":\"USD\"},\"TimeUnit\":\"MONTHLY\",\"BudgetType\":\"COST\",\"CostFilters\":{\"Service\":[\"AWS Lambda\"]}}" \
    --notifications-with-subscribers "[{\"Notification\":{\"NotificationType\":\"ACTUAL\",\"ComparisonOperator\":\"GREATER_THAN\",\"Threshold\":100},\"Subscribers\":[{\"SubscriptionType\":\"EMAIL\",\"Address\":\"$EMAIL\"}]}]"
fi

# One real render, cold then warm.
for run in cold warm; do
  at=$(date +%s%3N)
  aws lambda invoke --function-name $NAME --cli-binary-format raw-in-base64-out --cli-read-timeout 100 --payload fileb://test-event.json "$BUILD/reply.json" --query FunctionError --output text
  python3 -c "import json,base64,sys; r=json.load(open(sys.argv[1])); sys.exit('FAILED: '+str(r)[:600]) if 'webm' not in r else print(sys.argv[2], 'render ok:', len(base64.b64decode(r['webm']))//1024, 'kB')" "$BUILD/reply.json" $run
  echo "  $(($(date +%s%3N) - at)) ms"
done
echo; echo "Ready. Set this on the app's server and restart it:"; echo "  AUTOPILOT_GRAPHICS_FUNCTION=$NAME"
