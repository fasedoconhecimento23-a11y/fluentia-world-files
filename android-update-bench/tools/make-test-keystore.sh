#!/usr/bin/env bash
# Gera a chave de teste da bancada (PKCS12). NUNCA usar no Fluentia real.
# Requer keytool (JDK). A chave de teste e so para as APKs de demonstracao.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p keys
KEYSTORE="keys/bench-test.p12"
if [ -f "$KEYSTORE" ]; then
  echo "Ja existe: $KEYSTORE"
  exit 0
fi
keytool -genkeypair \
  -keystore "$KEYSTORE" \
  -storetype PKCS12 \
  -storepass "${BENCH_STORE_PASSWORD:-fluentia-bench-test}" \
  -alias "${BENCH_KEY_ALIAS:-fluentia-bench-test}" \
  -keypass "${BENCH_KEY_PASSWORD:-fluentia-bench-test}" \
  -keyalg RSA -keysize 2048 -validity 3650 \
  -dname "CN=Fluentia Bench Test, OU=Bancada, O=Teste, L=Demo, C=PT"
echo "Chave de teste criada em $KEYSTORE"
echo "Esta chave serve apenas para a bancada. Nao usar no Fluentia real."
