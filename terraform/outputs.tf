output "aws_region" {
  description = "The AWS region where resources were deployed"
  value       = var.aws_region
}

output "lambda_function_arn" {
  description = "The ARN of the Lambda function"
  value       = aws_lambda_function.fulfillment_lambda.arn
}

output "lambda_function_name" {
  description = "The name of the Lambda function"
  value       = aws_lambda_function.fulfillment_lambda.function_name
}

output "lambda_role_arn" {
  description = "The ARN of the IAM role for the Lambda function"
  value       = aws_iam_role.lambda_execution_role.arn
}

output "lex_service_role_arn" {
  description = "The ARN of the IAM role for Amazon Lex V2"
  value       = aws_iam_role.lex_service_role.arn
}

output "cloudwatch_log_group_name" {
  description = "The name of the CloudWatch Log Group for Lambda"
  value       = aws_cloudwatch_log_group.lambda_log_group.name
}
