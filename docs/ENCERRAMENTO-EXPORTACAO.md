# Encerramento e exportação de dados — NOX AUREA (rascunho)

> **RASCUNHO para revisão jurídica — não usar sem revisão de advogado/contador.**
>
> Como o bar sai do NOX AUREA levando os próprios dados, e o que é
> apagado depois. Baseado nas ferramentas que já existem na v3.1.0:
> exportação completa JSON e backup JSON pelo admin, bloqueio sem
> apagar dados e exclusão do estabelecimento pelo prestador.

## 1. Princípio

Os dados operacionais são do bar (ver contrato, cláusula 8). Cancelar a
assinatura não pode virar refém de dado: o bar exporta tudo em formato
aberto, confere o arquivo e só então o estabelecimento é excluído.
Nenhuma taxa de exportação é cobrada neste rascunho.

## 2. Processo de cancelamento

1. **Pedido por escrito** de qualquer parte (e-mail ou canal oficial do
   suporte), identificando o estabelecimento. Cancelamento pelo bar
   vale ao fim do período mensal já pago, sem multa (contrato,
   cláusula 5).
2. **Confirmação do prestador** com a data de encerramento do acesso e
   o prazo final para exportar (seção 3). Se houver mensalidade vencida,
   ela é tratada à parte — não bloqueia a exportação dos dados do bar
   neste rascunho (confirmar na revisão jurídica).
3. **Janela de exportação:** acesso mantido (ou reaberto só para o
   admin exportar, se já bloqueado por vencimento de trial/inadimplência
   combinada) durante o prazo da seção 3.
4. **Exclusão** do estabelecimento após o prazo, com confirmação ao bar
   (seção 5).

Trial que vence sem contratação segue o mesmo espírito: acesso
bloqueado sem apagar dados; o bar pode pedir a exportação dentro do
prazo da seção 3 ou reativar e continuar de onde parou.

## 3. Prazo para exportar

- **30 dias corridos** a partir da data de encerramento do acesso
  (proposta deste rascunho — confirmar na revisão e no contrato final).
- Dentro do prazo, o admin baixa quantas vezes precisar. O prestador
  avisa o bar antes do fim do prazo pelos contatos cadastrados; aviso
  não entregue por contato desatualizado não prorroga o prazo
  automaticamente.
- Precisando de mais tempo, o bar pede por escrito **antes** de vencer;
  prorrogação razoável não será negada sem motivo, mas dado guardado
  para sempre "por precaução" contraria a LGPD e este documento.

## 4. O que exportar e em que formato

Duas ferramentas já existentes, ambas **somente pelo admin do bar e
somente do próprio estabelecimento**:

| Ferramenta | Arquivo | Conteúdo |
|---|---|---|
| **Exportação completa** (LGPD) | `nox-aurea-exportacao.json` | Todos os dados do bar (abaixo) + metadados: quando foi gerada, por quem, estabelecimento e versão dos termos |
| **Backup do admin** | JSON formato v3 (centavos) | O mesmo núcleo de dados, no formato que o próprio NOX AUREA restaura |

Conteúdo: produtos, comandas, itens, histórico/auditoria, configurações
da casa, usuários, clientes e fiado (débitos e baixas), pagamentos,
registro de backups, chaves da fila offline e favoritos dos garçons.
Relatórios em **CSV** (comandas fechadas, por funcionário, produtos
vendidos, fiado em aberto) podem ser baixados à parte para abrir em
planilha.

Cuidados com o arquivo:

- JSON é formato aberto e legível por qualquer sistema/planilha com
  importação adequada, mas **não é** uma migração pronta para outro
  fornecedor — importar em outro sistema é trabalho do bar/novo
  fornecedor. Valores monetários vão em **centavos inteiros** (campos
  com sufixo `Centavos`).
- O arquivo contém **hashes de senha e segredos de configuração**
  (ex.: token de NFC-e): guardar sigiloso, fora de grupo aberto, e
  trocar segredos de terceiros (provedor de NFC-e) após a saída, se
  aplicável.
- Conferir o download na hora (arquivo abre, tamanho coerente, comandas
  e clientes presentes). Depois da exclusão, não há como gerar de novo.

## 5. Exclusão após o prazo

- Vencido o prazo sem prorrogação, o prestador **exclui o
  estabelecimento inteiro** do banco de produção (usuários, produtos,
  comandas, itens, clientes, pagamentos, histórico, configurações,
  sessões e demais dados daquele bar — somente dele, sem tocar outros
  estabelecimentos), pela função de exclusão já existente, que exige
  confirmação explícita do operador do sistema.
- **Confirmação de exclusão:** o prestador envia ao bar, por e-mail/
  canal oficial, confirmação com nome do estabelecimento, data da
  exclusão e a ressalva das cópias em backup abaixo.
- **Cópias em backup:** backups automáticos do servidor que contenham o
  banco inteiro expiram pela **rotação de 14 dias** (servidor Oracle);
  até lá, o dado excluído pode existir dentro dessas cópias, sem acesso
  operacional, e some quando a rotação passar. Backup/exportação que o
  próprio bar baixou é do bar e fica sob responsabilidade dele.
- Exclusão é **irreversível**: reativar depois significa começar um
  estabelecimento novo (o bar pode restaurar o backup JSON que guardou,
  se tiver arquivo íntegro e o prestador provisionar novo acesso).

## 6. O que pode ser retido (e por quem)

- **Pelo bar:** suas obrigações fiscais, trabalhistas e de consumidor
  continuam suas — notas emitidas, registros de venda/caixa, comissão e
  documentos que a lei manda guardar devem ser preservados pelo bar,
  inclusive a partir da exportação. O NOX AUREA não é arquivo fiscal do
  bar.
- **Pelo prestador:** somente o necessário para cumprir obrigação legal/
  fiscal própria e defender direitos (ex.: contrato, comprovantes de
  cobrança da assinatura, confirmação de exclusão e registros mínimos
  do encerramento), pelo prazo legal aplicável, sem usar dado
  operacional do bar para outra finalidade.
- Pedido de eliminação de titular (cliente/funcionário do bar) segue
  `docs/LGPD-TRATAMENTO-DADOS.md`, seção 5, respeitadas as retenções
  legais do controlador.

## 7. Encerramento pelo prestador

Se o prestador encerrar o serviço como um todo ou deixar de atender o
bar, aplicam-se o mesmo prazo de exportação e a mesma confirmação de
exclusão, com aviso prévio razoável (proposta: pelo menos 30 dias,
salvo impossibilidade legal/técnica grave, comunicada de imediato).
Dado do bar não é moeda de troca em nenhuma hipótese deste rascunho.
