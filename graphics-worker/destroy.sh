#!/usr/bin/env bash
# Removes everything deploy.sh created. Unset AUTOPILOT_GRAPHICS_FUNCTION on the
# app first (without it, or with the function gone, Autopilot uses plain text).
set -uo pipefail
NAME=clipiro-graphics
export AWS_REGION=${REGION:-ap-south-1}; export AWS_DEFAULT_REGION=$AWS_REGION AWS_PAGER=""
APP_USER=${APP_USER:?Set APP_USER to the app\'s IAM user name}
ACCOUNT=$(aws sts get-caller-identity --query Account --output text) || exit 1
aws iam delete-user-policy --user-name "$APP_USER" --policy-name $NAME-invoke
aws lambda delete-function --function-name $NAME
aws logs delete-log-group --log-group-name /aws/lambda/$NAME
aws iam delete-role-policy --role-name $NAME --policy-name logs
aws iam delete-role --role-name $NAME
aws budgets delete-budget --account-id "$ACCOUNT" --budget-name $NAME
