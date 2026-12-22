# FLUENTIA WORLD — Áudio offline, validador de conteúdos e motor de revisão

Este repositório tem três módulos independentes, todos sem dependências e sem integração com o Fluentia.

1. Áudio offline que não bloqueia a aprendizagem (docs/audio-offline.md).
2. Validador de conteúdos antes da integração (docs/validador-conteudos.md).
3. Motor de revisão espaçada por aceção (módulo anterior, documentado mais abaixo).

Nada foi integrado, publicado ou compilado remotamente. Todos os dados são fictícios.

## Áudio offline que não bloqueia a aprendizagem

Módulo autónomo para exercícios de audição: o leitor procura cada gravação pelo recordingId num catálogo de ficheiros locais e nunca usa serviços externos, voz de sistema nem gravações alternativas descarregadas da rede.

## Validador de conteúdos antes da integração

Ferramenta em Node.js, sem dependências, para verificar lotes de cartões de inglês antes de os integrar.

## Módulo anterior — Motor de revisão espaçada por aceção

Módulo autónomo, sem dependências, para rever vocabulário por aceção e por direção.

Requisito: Node.js 20 ou mais recente. Não é preciso npm install: o projeto não tem dependências.

node --test            # testes (ou: npm test)
node tools/serve.js    # demonstração em http://localhost:3006 (ou: npm start)
