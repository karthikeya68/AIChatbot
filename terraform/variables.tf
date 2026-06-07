variable "aws_region" {
  description = "The AWS region to deploy the resources to"
  type        = string
  default     = "us-east-1"
}

variable "project_name" {
  description = "Name prefix for the project resources"
  type        = string
  default     = "hospital-chatbot"
}

variable "lambda_function_name" {
  description = "Name of the Lambda function for Lex fulfillment"
  type        = string
  default     = "hospital-chatbot-fulfillment"
}
