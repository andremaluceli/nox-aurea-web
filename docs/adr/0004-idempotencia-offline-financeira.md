# ADR 0004 — Idempotência offline e financeira por chave do aparelho

Status: aceito (lançamento v1.3.0, pagamento v3.1.1; registrado na v3.2.0).

## Contexto
Wi-Fi de bar cai no meio do turno. Sem proteção, reconectar e reenviar
duplica item, baixa estoque duas vezes ou cobra o cliente de novo —
erro financeiro, não só visual.

## Decisão
Cada tentativa de lançamento/fechamento/pagamento parcial carrega
`chaveIdempotencia` (UUID gerado no aparelho). O servidor registra
(usuário + chave + estabelecimento) em `lancamentos_idempotentes`,
na mesma transação da operação. Reenvio devolve o resultado original
com `duplicado: true`; chave reusada p/ outra comanda/produto é 409.
A fila offline do aparelho (`public/fila-offline.js`) só sincroniza
com o mesmo login que criou o lançamento; recusa de negócio fica
visível como FALHA, nunca some sozinha.

## Consequências
- Retry é seguro em qualquer ponto (app, rede, servidor): o estado
  final é sempre consultável na comanda.
- A chave é por tentativa de confirmação, não por comanda: fechar de
  novo de propósito gera chave nova e segue as regras normais.
- Concorrência da mesma chave em paralelo é coberta por
  `test-concorrencia.js`.
