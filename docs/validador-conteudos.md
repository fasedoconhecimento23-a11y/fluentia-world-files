# FLUENTIA WORLD — Validador de conteúdos antes da integração

Ferramenta em Node.js **sem dependências** para verificar lotes de cartões de inglês antes de os integrar no jogo. Não está integrada em nenhuma app, não usa o código do Fluentia e não publica nem compila nada remotamente. Todos os dados são fictícios.

O validador separa dois tipos de achado:

- **Bloqueio** (`bloqueio`): regra objetiva violada (estrutura, IDs, referências, coerência entre opções e respostas aceites, IDs já distribuídos). Impede a aprovação automática.
- **Aviso** (`aviso`): precisa de **revisão humana** (naturalidade, variantes, formas marcadas, alterações de conteúdo). A ferramenta nunca declara que uma tradução é natural nem que um lote está linguisticamente aprovado.

> **Limite principal:** `ok: true` significa apenas "zero bloqueios objetivos". Todos os cartões recebem o aviso `NATURALNESS_UNVERIFIED`; `requiresHumanReview` é sempre `true`. Passar nos testes não é aprovação linguística.

---

## Comandos para reproduzir

Requisito: Node.js 20 ou mais recente (executado em Node v24.22.1). Não é preciso `npm install`.

```bash
# Testes (55 do módulo anterior + 25 deste módulo)
node --test

# Validação do lote de demonstração contra o registo de IDs já distribuídos (lote anterior)
node tools/content.js validate data/content/lote-demo.json --distributed data/content/lote-anterior.json

# Comparação entre o lote anterior e o lote novo (não altera os originais)
node tools/content.js compare data/content/lote-anterior.json data/content/lote-demo.json

# Relatório HTML offline (abrir docs/relatorio-conteudos.html diretamente no browser)
node tools/content.js report data/content/lote-demo.json --base data/content/lote-anterior.json --out docs/relatorio-conteudos.html

# Atalhos equivalentes
npm run content:validate
npm run content:compare
npm run content:report

# Opcional: medição com lote sintético de 10 000 cartões
node tools/benchmark-content.js

# Opcional: recriar os dados fictícios de demonstração
node tools/build-demo-content.js
```

`validate` sai com código `0` se não houver bloqueios e `1` se houver bloqueios (avisos não mudam o código de saída). `compare` e `report` saem com `0` quando o resultado é produzido. Erros de uso ou de ficheiro saem com `2`. `--json` imprime o resultado estruturado em `validate` e `compare`; `validate` aceita `--distributed <anterior.json>` e `report` aceita `--base <anterior.json>` (que também verifica os IDs já distribuídos) e `--generated-at <ISO-UTC>`.

### Ficheiros

| Ficheiro | Função |
| --- | --- |
| `src/content/validator.js` | Formato, normalização, `validateBatch`, `distributedRefsFromBatch`; regras e códigos. |
| `src/content/compare.js` | `compareBatches`: acrescentados, alterados, retirados, respostas aceites e IDs. |
| `src/content/report.js` | `buildReportData`, `renderReportHtml`, `generateReport`: relatório autocontido. |
| `tools/content.js` | CLI `validate`, `compare`, `report`. |
| `tools/build-demo-content.js` | Gera `data/content/lote-demo.json` e `data/content/lote-anterior.json`. |
| `tools/benchmark-content.js` | Mede validação, comparação e relatório num lote sintético. |
| `data/content/lote-demo.json` | 60 cartões de demonstração com casos bons e erros intencionais. |
| `data/content/lote-anterior.json` | Lote anterior usado para comparar e como registo de IDs já distribuídos. |
| `docs/relatorio-conteudos.html` | Relatório offline gerado (CSS e JavaScript inline, sem recursos externos). |
| `docs/validador-conteudos.md` | Este documento. |
| `docs/captura-relatorio-conteudos.png` | Captura real do relatório aberto no browser. |
| `tests/content-validator.test.js` | 13 testes do validador. |
| `tests/content-compare.test.js` | 7 testes da comparação. |
| `tests/content-report-cli.test.js` | 5 testes do relatório, CLI e lote sintético grande. |
| `tests/helpers/content-fixtures.js` | Lote mínimo, lote sintético e carregadores dos dados. |

O módulo de revisão espaçada anterior (`src/engine.js`, `src/state.js`, `web/`, `tools/serve.js`, `tests/engine.test.js`, etc.) não foi alterado.

---

## Formato JSON (`fluentia-world.content`, versão 1)

Um lote é um único ficheiro JSON:

```json
{
  "format": "fluentia-world.content",
  "formatVersion": 1,
  "batchId": "demo-60",
  "title": "Lote de demonstração — 60 cartões",
  "locale": "pt-PT",
  "description": "Dados fictícios…",
  "words": [
    {
      "id": "w-interest",
      "en": "interest",
      "senses": [
        {
          "id": "interest-finance",
          "pt": "juros",
          "definition": {
            "en": "money paid for borrowing money or earned on savings",
            "pt": "rendimento do capital ou preço pago por um empréstimo"
          }
        }
      ]
    }
  ],
  "examples": [
    {
      "id": "ex-interest-finance-1",
      "senseId": "interest-finance",
      "en": "The bank charges interest on the loan.",
      "pt": "O banco cobra juros sobre o empréstimo."
    }
  ],
  "questions": [
    {
      "id": "card-interest-finance-en-pt",
      "senseId": "interest-finance",
      "direction": "en-pt",
      "prompt": "The bank charges ___ on the loan.",
      "options": ["juros", "juro", "interesse", "casca"],
      "acceptedAnswers": ["juros", "juro"],
      "exampleIds": ["ex-interest-curiosity-1", "ex-interest-finance-1"],
      "explanation": "Em inglês, “interest” traduz-se por “juros” neste sentido…"
    }
  ]
}
```

(exemplo abreviado; o primeiro `exampleIds` acima é precisamente o erro intencional do lote de demonstração).

| Nível | Campos | Regras |
| --- | --- | --- |
| Lote | `format`, `formatVersion`, `batchId`, `title`, `locale`, `description` (opcional), `words`, `examples`, `questions` | `format` = `fluentia-world.content`; `formatVersion` = `1`; `locale` = `pt-PT`. Versão desconhecida é bloqueio. |
| Palavra | `id`, `en`, `senses[]` | Uma entrada por palavra; palavras com vários sentidos têm várias aceções em `senses`. |
| Aceção | `id`, `pt`, `definition.en`, `definition.pt` | `id` estável e único; `pt` é a tradução PT-PT canónica; a definição é bilingue. |
| Exemplo | `id`, `senseId`, `en`, `pt` | Exemplo bilingue guardado à parte e ligado a **uma** aceção por `senseId`. |
| Pergunta (cartão) | `id`, `senseId`, `direction`, `prompt`, `options[]`, `acceptedAnswers[]`, `exampleIds[]`, `explanation` | Um cartão por aceção e direção (`en-pt` ou `pt-en`). `id` é a chave estável do cartão para o progresso. `exampleIds` é ordenado: `exampleIds[0]` é o exemplo mostrado primeiro depois do acerto. |

- **IDs:** `[A-Za-z0-9][A-Za-z0-9_-]*`. Cada cartão tem de ter um ID estável, único e não reutilizado para outro sentido/direção. O ID não deve ser derivado da posição no ficheiro nem do texto da pergunta.
- **Respostas e opções:** `acceptedAnswers` contém todas as respostas textuais aceites (em PT-PT quando `direction` é `en-pt`; em inglês quando é `pt-en`). A tradução canónica (`sense.pt` em `en-pt`, `word.en` em `pt-en`) tem de constar de `acceptedAnswers`. Cada resposta aceite tem de corresponder a exatamente uma opção; uma resposta aceite presente em duas opções é bloqueio.
- **Comparação textual:** para detetar respostas em duas opções, opções duplicadas e alterações de respostas aceites, o texto é normalizado (maiúsculas, acentos e pontuação ignorados; espaços colapsados). O texto original nunca é alterado nem normalizado no ficheiro.
- **Exemplos por referência:** um cartão sem `exampleIds`, com referência inexistente ou com exemplo de outra aceção é bloqueio. Se `exampleIds[0]` pertencer a outra aceção, o código é `PRIMARY_EXAMPLE_WRONG_SENSE` — é o caso "o cartão mostra primeiro outra aceção depois do acerto".
- **IDs já distribuídos:** `validateBatch(lote, { distributed })`, `validate --distributed <anterior.json>` e `report --base <anterior.json>` usam as perguntas do lote anterior como registo de IDs já distribuídos. Um ID distribuído que desapareça ou que passe a ter outro `senseId`/`direction` é bloqueio. IDs novos não são bloqueados.

### API

```js
import { validateBatch, distributedRefsFromBatch } from './src/content/validator.js';
import { compareBatches } from './src/content/compare.js';
import { generateReport } from './src/content/report.js';

const validacao = validateBatch(lote, { distributed: loteAnterior });
// { ok, requiresHumanReview: true, disclaimer, findings, blockers, warnings, counts, stats }

const comparacao = compareBatches(loteAnterior, loteNovo);
// { summary, added, removed, changed, renamed, findings, blockers, warnings }

const relatorio = generateReport({ batch: loteNovo, base: loteAnterior, generatedAt });
// { html, validation, comparison, findings, counts, ... }
```

Cada achado tem sempre a forma:

```json
{
  "severity": "bloqueio",
  "code": "PRIMARY_EXAMPLE_WRONG_SENSE",
  "cardId": "card-interest-finance-en-pt",
  "field": "exampleIds[0]",
  "direction": "en-pt",
  "reason": "O primeiro exemplo mostrado \"ex-interest-curiosity-1\" pertence à aceção \"interest-curiosity\", mas o cartão é da aceção \"interest-finance\"."
}
```

`direction` é `en-pt`, `pt-en` ou `lote` (achados do lote inteiro, sem cartão específico; `cardId` = `(lote)`). Achados de comparação podem incluir `before` e `after`. `validateBatch` nunca lança por causa de dados malformados: devolve bloqueios. `compareBatches` exige dois objetos com uma lista `questions` e lança `TypeError` se tal não acontecer; o CLI converte isso em erro de uso.

---

## O que o validador deteta

### Bloqueios objetivos

| Código | O que deteta | Cartão / campo |
| --- | --- | --- |
| `INVALID_BATCH`, `INVALID_FORMAT`, `UNSUPPORTED_FORMAT_VERSION`, `UNSUPPORTED_LOCALE`, `INVALID_FIELD`, `EMPTY_COLLECTION`, `INVALID_WORD`, `INVALID_SENSE`, `INVALID_EXAMPLE`, `INVALID_QUESTION` | Estrutura inválida, versão desconhecida, locale diferente de `pt-PT`, campos em falta. | `(lote)` ou cartão; campo concreto |
| `INVALID_ID`, `DUPLICATE_ID` | ID com formato inválido ou repetido (palavra, aceção, exemplo ou cartão). | `id` ou `words[…]` / `examples[…]` |
| `QUESTION_WITHOUT_SENSE` | Pergunta sem `senseId` ou com `senseId` inexistente. | cartão; `senseId` |
| `DUPLICATE_SENSE_DIRECTION` | Dois cartões diferentes para a mesma aceção e direção. | cartão; `senseId` |
| `INVALID_DIRECTION`, `INVALID_OPTIONS`, `MISSING_ACCEPTED_ANSWERS` | Direção fora de `en-pt`/`pt-en`, opções em falta ou repetidas em bruto, respostas aceites em falta. | cartão; campo |
| `ANSWER_IN_MULTIPLE_OPTIONS` | Uma resposta aceite aparece em duas ou mais opções (mesmo mudando maiúsculas/acentos/pontuação). | cartão; `options` |
| `DUPLICATE_OPTION` | Duas opções distratoras equivalentes depois da normalização. | cartão; `options` |
| `ACCEPTED_ANSWER_NOT_IN_OPTIONS` | Uma resposta aceite não aparece em nenhuma opção: o jogador não a pode escolher. | cartão; `options` |
| `SENSE_TRANSLATION_NOT_ACCEPTED`, `WORD_NOT_ACCEPTED` | A tradução PT-PT canónica da aceção (em `en-pt`) ou o termo inglês (em `pt-en`) não está nas respostas aceites. | cartão; `acceptedAnswers` |
| `MISSING_EXAMPLE` | Cartão sem `exampleIds` (ou lista vazia). | cartão; `exampleIds` |
| `EXAMPLE_NOT_FOUND` | Referência para exemplo inexistente. | cartão; `exampleIds[i]` |
| `PRIMARY_EXAMPLE_WRONG_SENSE` | O primeiro exemplo (`exampleIds[0]`) pertence a outra aceção. | cartão; `exampleIds[0]` |
| `EXAMPLE_WRONG_SENSE` | Outro exemplo referenciado pertence a outra aceção. | cartão; `exampleIds[i]` |
| `EXAMPLE_UNKNOWN_SENSE` | Exemplo guardado com `senseId` inexistente. | `(lote)`; `examples[i].senseId` |
| `DISTRIBUTED_ID_MISSING` | Um ID já distribuído desapareceu do lote. | ID antigo; `id` |
| `DISTRIBUTED_ID_CHANGED` | Um ID já distribuído passou a ter outro `senseId` ou `direction`. | cartão; `senseId` / `direction` |

### Avisos para revisão humana

| Código | O que sinaliza |
| --- | --- |
| `NATURALNESS_UNVERIFIED` | Emitido **em todos os cartões**: a naturalidade e adequação PT-PT das traduções, opções, exemplos e explicação não são verificadas automaticamente. |
| `ACCEPTED_ANSWER_VARIANT_REVIEW` | Há mais de uma resposta aceite distinta no mesmo cartão (ex.: `elevador`/`ascensor`, `advogado`/`advogada`). Confirme se são variantes naturais em PT-PT, se o registo é adequado e se alguma deve ser rejeitada. |
| `PT_VARIANT_REVIEW` | Uma opção coincide (depois de normalizada) com uma forma marcada como brasileira na heurística `PT_BR_MARKERS` (`banheiro`, `onibus`, `geladeira`, `celular`, `cafe da manha`, `bilhete de onibus`). Confirme se é um distrator intencional. É uma lista fixa e limitada; não é uma autoridade linguística. |

Os avisos **não** são erros e não são resolvidos pela ferramenta. A ferramenta não tem nenhum código ou campo que classifique uma tradução como "natural" ou "aprovada".

---

## Demonstração: 60 cartões e erros intencionais

`data/content/lote-demo.json` tem **24 palavras, 30 aceções e 60 cartões** (30 `en-pt` e 30 `pt-en`), com 60 IDs de cartão únicos. `data/content/lote-anterior.json` tem outros 60 cartões e difere apenas nos três pontos descritos na secção de comparação.

- **Palavra com vários sentidos:** `interest` tem `interest-finance` ("juros") e `interest-curiosity` ("interesse"), com exemplos e cartões separados; o mesmo acontece com `bank`, `spring`, `match`, `light` e `bark`.
- **Acentos:** `fósforo`, `pêssego`, `café`, `relógio`, `reunião`, `sensível`, `pequeno-almoço`, `advogado`/`advogada`, etc. Os acentos são preservados nos dados, no JSON e no relatório.
- **Variantes PT-PT aceites:** `juros`/`juro`, `fila`/`bicha`, `elevador`/`ascensor`, `gelado`/`sorvete`, `advogado`/`advogada`, `na verdade`/`realmente` — seis cartões com aviso `ACCEPTED_ANSWER_VARIANT_REVIEW`.
- **Forma marcada como brasileira:** a opção distratora `banheiro` no cartão `card-toilet-room-en-pt` gera um aviso `PT_VARIANT_REVIEW` em `options[1]`.

### Erros intencionais no lote atual

| # | Cartão | Campo | Código | Porquê |
| --- | --- | --- | --- | --- |
| 1 | `card-interest-finance-en-pt` | `exampleIds[0]` | `PRIMARY_EXAMPLE_WRONG_SENSE` | Pergunta sobre **juros** mostra primeiro `ex-interest-curiosity-1` ("Ela não mostrou interesse pelo filme."). |
| 2 | `card-clock-device-pt-en` | `senseId` | `QUESTION_WITHOUT_SENSE` | Aponta para `clock-time`, aceção que não existe. |
| 3 | `card-match-fire-en-pt` | `options` | `ANSWER_IN_MULTIPLE_OPTIONS` | `fósforo` e `fosforo` são a mesma opção depois de normalizar; a resposta aceite aparece nas duas. |
| 4 | `card-peach-fruit-pt-en` | `exampleIds` | `MISSING_EXAMPLE` | Cartão sem exemplo (`[]`). |
| 5 | `card-journey-trip-en-pt` | `options` | `ACCEPTED_ANSWER_NOT_IN_OPTIONS` | A resposta aceite `jornada` não aparece nas opções (`viagem`, `dia`, `jornal`): o jogador não a pode escolher. |
| 6 | `(lote)` — `examples[30]` | `examples[30].id` | `DUPLICATE_ID` | `ex-bank-river-1` está repetido (31 exemplos, 30 IDs únicos). |
| 7 | `card-ticket-old-en-pt` | `id` | `DISTRIBUTED_ID_MISSING` | Só com `--distributed`/`--base`: o ID já distribuído desapareceu; o cartão passou a chamar-se `card-ticket-pass-en-pt`. |

Contagens da validação do lote atual com `--distributed data/content/lote-anterior.json`: **7 bloqueios, 67 avisos** (60 `NATURALNESS_UNVERIFIED` + 6 `ACCEPTED_ANSWER_VARIANT_REVIEW` + 1 `PT_VARIANT_REVIEW`). Sem lote anterior são 6 bloqueios e os mesmos 67 avisos. Os restantes 53 cartões, sem erro intencional, continuam a ter avisos de revisão humana — não são "aprovados" automaticamente.

---

## Comparação entre lotes

`compareBatches(anterior, novo)` indexa os cartões pelo `id` e devolve:

- `added` — IDs que só existem no lote novo;
- `removed` — IDs que só existiam no lote anterior (com `replacedBy` se houver um par provável);
- `changed` — cartões com o mesmo ID e campos diferentes, com `fields: [{ field, before, after }]`;
- `renamed` — pares prováveis de renomeação;
- `findings` — avisos/bloqueios com cartão, campo e motivo; `summary` com as contagens.

**Alterações de IDs e risco para o progresso:**

| Código | Gravidade | Significado |
| --- | --- | --- |
| `ID_RENAMED_SUSPECTED` | bloqueio | Um ID retirado e um ID acrescentado têm a mesma aceção e direção; se for uma renomeação, o progresso dos alunos fica no ID antigo. |
| `ID_REMOVED` | bloqueio | ID retirado sem par de renomeação; o progresso existente pode perder-se. |
| `ID_IDENTITY_CHANGED` | bloqueio | O mesmo ID passou a apontar para outro `senseId` ou `direction`; o progresso pode ser atribuído ao cartão errado. |
| `CARD_ADDED` | aviso | Cartão novo sem correspondência anterior; conteúdo por rever. |

**Alterações de respostas aceites e outros campos:**

| Código | Gravidade | Significado |
| --- | --- | --- |
| `ACCEPTED_ANSWER_REMOVED` | bloqueio | Uma resposta que era aceite deixou de ser aceite. O motivo indica se a pergunta e as opções não mudaram e se a opção ainda é apresentada. |
| `ACCEPTED_ANSWER_ADDED` | aviso | Nova resposta aceite; confirmar manualmente que é válida e natural. |
| `PROMPT_CHANGED`, `OPTIONS_CHANGED`, `EXAMPLES_CHANGED`, `EXPLANATION_CHANGED`, `EXAMPLE_CONTENT_CHANGED` | aviso | Campo alterado, com `before`/`after`; quando o primeiro exemplo muda, o motivo di-lo explicitamente. Também é detetada a alteração do texto de um exemplo referenciado nos dois lotes, mesmo que `exampleIds` não mude. |

### O que a comparação da demonstração mostra

`node tools/content.js compare data/content/lote-anterior.json data/content/lote-demo.json`:

- **Acrescentados (1):** `card-ticket-pass-en-pt`
- **Retirados (1):** `card-ticket-old-en-pt` (provável novo ID: `card-ticket-pass-en-pt`, mesma aceção `ticket-pass` e direção `en-pt`) → `ID_RENAMED_SUSPECTED` (bloqueio)
- **Alterados (1):** `card-queue-line-en-pt`, apenas `acceptedAnswers`, de `["fila", "bicha"]` para `["fila"]`. O enunciado e as opções são idênticos nos dois lotes e `bicha` continua a ser apresentada como opção, mas deixou de ser aceite → `ACCEPTED_ANSWER_REMOVED` (bloqueio). É a "edição que muda a resposta sem mudar a pergunta".
- **Sem alterações:** 58 cartões.

Resumo: `added: 1`, `changed: 1`, `removed: 1`, `renamedSuspects: 1`, `acceptedAnswerChanges: 1`, 2 bloqueios, 0 avisos. O relatório junta estes 2 bloqueios aos 7 da validação: **9 bloqueios e 67 avisos (76 achados)**.

Os ficheiros originais nunca são corrigidos, reordenados ou reescritos. Os testes comparam os objetos antes/depois e o CLI compara os bytes dos ficheiros antes/depois de `validate`, `compare` e `report`.

---

## Relatório HTML offline

`docs/relatorio-conteudos.html` é um documento único, autocontido:

- CSS e JavaScript **inline**; sem `<link>`, sem scripts externos, sem fontes ou imagens remotas, sem `fetch`; não tem URLs `http(s)`. Pode ser aberto diretamente no browser (por exemplo, por `file://`).
- **Resumo:** cartões, palavras/aceções, exemplos, bloqueios, avisos e comparação (1/1/1).
- **Faixa de limite:** "Passar nas verificações automáticas não valida traduções."
- **Tabela de bloqueios e avisos:** colunas Gravidade, Origem, Cartão, Campo, Direção e Motivo (mais `Antes → Depois` quando aplicável).
- **Filtros:** `Gravidade` (todas / só bloqueios / só avisos), `Direção de tradução` (todas / `EN → PT` / `PT → EN` / lote inteiro), `Origem` (validação / comparação) e pesquisa por cartão, campo ou motivo; botão "Limpar filtros" e contagem "A mostrar X de Y achados". O filtro por direção usa `data-direction` em cada linha.
- **Comparação:** cartões acrescentados, alterados (com Antes/Depois) e retirados, incluindo o aviso de provável ID substituído.
- **Cartões do lote:** tabela com os 60 cartões, direção, pergunta, respostas aceites, primeiro exemplo e estado.
- **Formato e limites:** explicação do que é e do que não é verificado.
- Conteúdo dinâmico é escapado em HTML (título, IDs, enunciados, respostas, exemplos e motivos).

Verificação real no Chrome do ambiente, com o relatório servido pelo servidor local: título correto, 60 linhas de cartões, 76 linhas de achados, sem overflow horizontal. Os filtros foram acionados na página: `bloqueio` → 9 linhas; `bloqueio` + `PT → EN` → 2 linhas (`card-clock-device-pt-en`, `card-peach-fruit-pt-en`); `aviso` + `PT → EN` → 30 linhas; origem `comparação` → 2 linhas; "Limpar filtros" → 76 linhas.

![Relatório do validador de conteúdos](captura-relatorio-conteudos.png)

O relatório foi aberto através do servidor local (HTTP/HTTPS do ambiente). Não foi testado abrir por `file://`, nem noutros browsers, nem em ecrãs de telemóvel.

---

## Testes e tempos medidos

```bash
node --test
```

**Resultado da última execução completa (21/12/2026, Node v24.22.1): 80 testes, 80 passaram, 0 falharam** (55 do módulo de revisão anterior + 25 deste módulo).

| Ficheiro novo | Testes | Cobertura |
| --- | --- | --- |
| `tests/content-validator.test.js` | 13 | 60 cartões e 30 aceções; 6 palavras polissémicas; acentos; variantes PT-PT; erros intencionais; perda de ID distribuído; `NATURALNESS_UNVERIFIED` em todos os cartões e `requiresHumanReview: true`; variantes como aviso e nunca bloqueio; normalização sem alterar o original; IDs duplicados (cartão, aceção, exemplo, palavra); pergunta sem aceção; resposta em duas opções; opção distratora duplicada; resposta aceite fora das opções; tradução canónica e termo inglês não aceites; exemplo primário e secundário noutro sentido; cartão sem exemplo; referência inexistente; ID distribuído removido ou reatribuído; entradas malformadas sem exceção e todos os achados com cartão, campo e motivo. |
| `tests/content-compare.test.js` | 7 | acrescentado/alterado/retirado; perda de ID e renomeação provável; edição de resposta sem mudar pergunta; remover resposta = bloqueio, acrescentar = aviso; identidade do ID alterada; texto de exemplo alterado; troca do primeiro exemplo; pureza dos lotes; erros de entrada. |
| `tests/content-report-cli.test.js` | 5 | HTML offline sem URLs nem recursos externos; filtros de gravidade e direção; 76 achados e 60 cartões; secção de comparação; escape de HTML; CLI `validate`/`compare`/`report` e códigos de saída; ficheiros originais iguais; relatório determinístico com a mesma data; erros de uso; **lote sintético grande com tempo medido**; `buildReportData` sem mutações. |

### Lote sintético grande — tempo realmente medido

O teste `lote sintético grande` em `tests/content-report-cli.test.js` gera um lote válido de **4 000 cartões** (2 000 aceções), valida-o, compara-o com um lote de 3 999 cartões e gera o relatório HTML. Tempo medido com `performance.now()` na última execução do teste (21/12/2026, Node v24.22.1):

| Operação | Cartões | Tempo medido | Resultado |
| --- | --- | --- | --- |
| Validação | 4 000 | **41,5 ms** | 0 bloqueios, 4 000 avisos de revisão humana |
| Comparação | 4 000 vs 3 999 | **28,2 ms** | 1 acrescentado, 0 alterados, 0 retirados |
| Relatório HTML | 4 000 | **378,5 ms** | HTML de 7,08 MB, 4 000 linhas de achados e 4 000 cartões |

Medição adicional com `node tools/benchmark-content.js` (lote sintético de **10 000 cartões** / 5 000 aceções, execução de 21/12/2026 às 08:02:50 UTC, Node v24.22.1):

| Operação | Tempo medido |
| --- | --- |
| Validação | **115,7 ms** (0 bloqueios, 10 000 avisos) |
| Validação com 10 000 IDs distribuídos | **99,7 ms** |
| Comparação (10 000 vs 9 999) | **69,9 ms** |
| Relatório HTML (10 000 cartões, 17,68 MB) | **1 712,6 ms** |
| Total das três operações | **1 997,9 ms** |

São medições únicas, dependentes da máquina e da carga; não são garantias de desempenho. O teste usa limites largos (validação e comparação < 2 s; relatório < 8 s) e imprime sempre o tempo real medido no diagnóstico do `node --test`.

### O que foi executado

- `node --test` — 80/80, exit 0.
- `node tools/content.js validate data/content/lote-demo.json --distributed data/content/lote-anterior.json` — 7 bloqueios, 67 avisos, saída 1; `--json` validado nos testes.
- `node tools/content.js compare data/content/lote-anterior.json data/content/lote-demo.json` — 1 acrescentado, 1 alterado, 1 retirado, 2 bloqueios; ficheiros originais intactos.
- `node tools/content.js report … --out docs/relatorio-conteudos.html` — relatório gerado.
- `node tools/benchmark-content.js` — tempos acima.
- Relatório aberto no Chrome do ambiente e filtros acionados (valores na secção do relatório); captura em `docs/captura-relatorio-conteudos.png`.
- Os testes do módulo anterior continuam a passar sem alterações.

### O que ficou por testar

- **Conteúdo real do Fluentia** — não foi pedido nem usado; não houve acesso ao código nem aos dados reais. Todos os dados são fictícios.
- **Naturalidade, adequação PT-PT e semântica das traduções e exemplos** — não são verificáveis por regras automáticas. Os avisos assinalam para revisão humana; a ferramenta não os resolve e não substitui um revisor.
- **Exemplos que pertencem à aceção certa por `senseId` mas têm texto semanticamente errado** — a referência é verificada; o significado do texto não pode ser garantido automaticamente.
- **Lista de formas brasileiras** — é uma heurística pequena e exata; não deteta todas as variantes nem avalia registo.
- **Lotes reais com dezenas de milhares de cartões** — o lote sintético testado tem 4 000 cartões no teste e 10 000 no benchmark; acima disso o tempo e a memória não foram medidos.
- **Abrir o relatório por `file://` e noutros browsers** (Firefox, Safari) e **em telemóvel/leitor de ecrã** — os filtros só foram acionados no Chrome do ambiente, via servidor local.
- **Comparação de alterações fora de `questions`** — palavras, aceções e definições não são comparadas como entidades próprias; a tradução canónica não aceite é apanhada pela validação do lote novo, e exemplos referenciados alterados são assinalados nos cartões que os usam.
- **Integração no jogo, publicação ou compilação** — não foi feita, por instrução.

---

## Decisões e limites

- **IDs de cartão independentes dos IDs de aceção:** o cartão tem `id` próprio, estável, que serve de chave de progresso. O mesmo ID de cartão não pode ser reutilizado para outra aceção/direção; um ID distribuído que desapareça ou mude de identidade é bloqueio. IDs novos são permitidos.
- **`exampleIds` ordenado:** o primeiro elemento é o exemplo primário (mostrado depois do acerto); por isso a ordem é validada e comparada.
- **Respostas normalizadas para comparar, nunca para apresentar:** a normalização só serve para decidir se duas opções/respostas são equivalentes; os textos originais ficam intactos.
- **Avisos de variantes não são bloqueios:** `elevador`/`ascensor` ou `advogado`/`advogada` podem ser ambos válidos; a ferramenta não decide isso, pede revisão humana. Se uma variante aceite não estiver nas opções, o bloqueio é objetivo (`ACCEPTED_ANSWER_NOT_IN_OPTIONS`).
- **`NATURALNESS_UNVERIFIED` em todos os cartões:** garante que nenhum cartão sai do validador como linguisticamente aprovado. Um lote sem bloqueios continua a exigir revisão humana.
- **O lote anterior serve de registo de IDs distribuídos:** `--base`/`--distributed` extraem `{ id, senseId, direction }` das perguntas do lote anterior e verificam-nos contra o lote novo. Não é preciso um ficheiro de manifesto separado.
- **Sem dependências, sem rede, sem integração:** a ferramenta só lê e escreve ficheiros locais; o relatório não faz pedidos de rede.
