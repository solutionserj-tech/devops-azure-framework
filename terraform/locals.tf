locals {
  # Marca de gestion aplicada a todo lo que se crea aqui, para que quien lo
  # encuentre en el portal sepa que editarlo a mano no sobrevive al proximo
  # `apply`. Las etiquetas del usuario van despues y pueden sobrescribirla.
  common_tags = merge({ managed_by = "terraform" }, var.tags)
}
