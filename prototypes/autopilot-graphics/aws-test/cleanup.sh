#!/usr/bin/env bash
# Removes everything run.sh created, including the buckets that HyperFrames and
# SAM leave behind. Touches only this test's own names.
set -uo pipefail
cd "$(dirname "$0")"
STACK=clipiro-graphics-test
REGION=${REGION:-ap-south-1}
export AWS_REGION=$REGION AWS_DEFAULT_REGION=$REGION
ACCOUNT=$(aws sts get-caller-identity --query Account --output text) || exit 1

empty_bucket() { # every version and delete marker, then the bucket
  local b=$1 kind batch
  for kind in Versions DeleteMarkers; do
    while :; do
      batch=$(aws s3api list-object-versions --bucket "$b" --max-items 500 --query "{Objects: $kind[].{Key:Key,VersionId:VersionId}, Quiet: \`true\`}" --output json) || return 1
      case $batch in *'"Key"'*) ;; *) break ;; esac
      aws s3api delete-objects --bucket "$b" --delete "$batch" >/dev/null || return 1
    done
  done
}
remove_bucket() { empty_bucket "$1" && aws s3api delete-bucket --bucket "$1" && echo "Removed bucket $1"; }

# Read the bucket from the stack itself, never by guessing at names.
BUCKET=$(aws cloudformation describe-stack-resources --stack-name "$STACK" --query "StackResources[?LogicalResourceId=='RenderBucket'].PhysicalResourceId" --output text 2>/dev/null)
[ -n "$BUCKET" ] && [ "$BUCKET" != None ] && echo "$BUCKET" > .render-bucket
aws cloudformation delete-stack --stack-name "$STACK" && aws cloudformation wait stack-delete-complete --stack-name "$STACK" && echo "Removed stack $STACK"
if [ -s .render-bucket ]; then remove_bucket "$(cat .render-bucket)" && rm .render-bucket; fi

if [ -f .sam-bucket-is-ours ]; then
  SAM=$(aws cloudformation describe-stack-resources --stack-name aws-sam-cli-managed-default --query "StackResources[?ResourceType=='AWS::S3::Bucket'].PhysicalResourceId" --output text 2>/dev/null)
  if [ -n "$SAM" ] && [ "$SAM" != None ]; then
    empty_bucket "$SAM"
    aws cloudformation delete-stack --stack-name aws-sam-cli-managed-default && aws cloudformation wait stack-delete-complete --stack-name aws-sam-cli-managed-default && echo "Removed SAM's upload bucket"
  fi
  rm .sam-bucket-is-ours
fi
# Lambda makes this log group itself, so deleting the stack leaves it.
aws logs delete-log-group --log-group-name /aws/lambda/hyperframes-render 2>/dev/null && echo "Removed the Lambda log"
aws budgets delete-budget --account-id "$ACCOUNT" --budget-name "$STACK" 2>/dev/null && echo "Removed the budget alert"
rm -rf .hyperframes /tmp/clipiro-graphics-tools

echo; echo "Anything left from this test:"
aws cloudformation describe-stacks --stack-name "$STACK" --query 'Stacks[].StackStatus' --output text 2>/dev/null || echo "  nothing"
