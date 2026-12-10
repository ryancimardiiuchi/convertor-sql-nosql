#!/usr/bin/env bash
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "Node.js não encontrado. Instale em https://nodejs.org"; exit 1; }
[ -d node_modules ] || { echo "Instalando dependências, aguarde..."; npm install; }
node server.js
