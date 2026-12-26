output "instance_id" {
  description = "EC2 instance ID used for Systems Manager deployments."
  value       = aws_instance.app.id
}

output "public_ip" {
  description = "Public IP address serving the application over HTTP."
  value       = aws_instance.app.public_ip
}
