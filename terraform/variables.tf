variable "aws_region" {
  description = "AWS region where the EC2 instance and parameters are deployed."
  type        = string
  default     = "us-east-1"
}

variable "instance_type" {
  description = "EC2 instance size for the application host."
  type        = string
  default     = "t3.micro"
}

variable "backend_image" {
  description = "Docker Hub backend image repository."
  type        = string
  default     = "apstiyke72/quantplux-bank-management-app-backend"
}

variable "frontend_image" {
  description = "Docker Hub frontend image repository."
  type        = string
  default     = "apstiyke72/quantplux-bank-management-app-frontend"
}
