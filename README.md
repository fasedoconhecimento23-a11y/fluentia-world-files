# FLUENTIA WORLD

Módulo autónomo de revisão espaçada por aceção, validador de conteúdos e áudio offline.

## Arranque rápido

```bash
node --test            # 111 testes
node tools/serve.js    # demonstração em http://localhost:3006
```

Sem dependências. Node.js 20+.

## Estrutura

- `src/engine.js` — motor puro de revisão espaçada
- `src/state.js` — estado, sessão, rascunho
- `src/portability.js` — exportar/importar JSON
- `src/storage.js` — armazenamento tolerante a falhas
- `src/audio/` — leitor de áudio offline
- `src/content/` — validador, comparador, relatório
- `web/` — interface web
- `data/` — dados de demonstração
- `tests/` — testes
- `tools/` — ferramentas CLI
- `docs/` — documentação

## Licença

Uso interno. Dados fictícios.
