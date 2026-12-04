#!/bin/bash
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "No se encuentra Node.js. Instálalo desde https://nodejs.org (versión LTS) y vuelve a abrir este archivo."
  read -n 1 -s -r -p "Pulsa una tecla para cerrar"
  exit 1
fi
echo "Abre en este ordenador: http://localhost:3000"
echo "Los demás ordenadores deben usar la dirección 'En la misma red' que aparece abajo."
echo "NO cierres esta ventana durante la partida."
node server.js
