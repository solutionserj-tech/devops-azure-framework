output "granted_roles" {
  description = <<-EOT
    Que rol tiene cada identidad y sobre que. Sirve para comprobar el minimo
    privilegio sin abrir el portal: `terraform output granted_roles`.
  EOT
  value = {
    for key, assignment in local.role_assignments : key => {
      role  = assignment.role
      scope = assignment.scope
    }
  }
}
