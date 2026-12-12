# Política de suporte e disponibilidade — NOX AUREA (rascunho)

> **RASCUNHO para revisão jurídica — não usar sem revisão de advogado/contador.**
>
> Política honesta para uma operação pequena, em fase piloto: sem
> promessa de atendimento 24/7 e sem SLA que hoje não existe. Os horários
> abaixo são **proposta a confirmar pelo dono antes de publicar** — só
> prometer o que dá para cumprir de verdade, inclusive em fim de semana
> de movimento.

## 1. Canais de suporte

- WhatsApp/telefone comercial: [PREENCHER: telefone/WhatsApp comercial]
- E-mail: [PREENCHER: e-mail comercial]
- Responsável pelo suporte: [PREENCHER: nome do responsável — MEI]

Fora desses canais (rede social pessoal, recado por terceiro), o pedido
pode não ser visto a tempo. Ao chamar, informe: nome do bar, seu login,
o que estava fazendo, mensagem de erro/print e se o turno está parado.

Antes de chamar, vale conferir a **ajuda dentro do aplicativo** (aba
Ajuda, por perfil) e o manual da equipe — login bloqueado, lançamento
pendente offline e troca de senha costumam se resolver ali.

## 2. Horários (proposta realista — confirmar antes de publicar)

| Janela | Proposta | Para quê |
|---|---|---|
| Atendimento comercial | segunda a sábado, das 10h às 18h (horário de Brasília) | Dúvidas, cadastro, treinamento, cobrança, pedidos de melhoria |
| Emergência em turno | segunda a sábado, das 18h às 23h, **melhor esforço** pelo WhatsApp | Somente severidade S1 (seção 3) com o bar em operação |
| Domingo/feriado e madrugada | sem atendimento garantido; mensagem é respondida no próximo dia útil | — |

"Melhor esforço" significa: a mensagem é vista e respondida assim que
possível dentro da janela, **sem garantia de resposta imediata** — quem
atende é uma operação pequena, não uma central com plantão. Se o dono
não puder cumprir alguma janela (ex.: trabalha no turno da noite), a
janela deve ser reduzida no texto final em vez de prometida e descumprida.

## 3. Severidades e prazos-alvo (metas, não garantias)

Prazos-alvo de **primeira resposta** dentro das janelas da seção 2.
São metas de trabalho, não SLA contratual com multa/crédito — se um dia
houver SLA, ele entra por aditivo com preço compatível.

| Severidade | Exemplo | Primeira resposta (alvo) |
|---|---|---|
| **S1 — turno parado** | Sistema fora do ar para o bar; ninguém consegue abrir/fechar comanda; login de todos bloqueado sem causa aparente | Até 1 hora na janela de emergência; fora dela, no início da próxima janela |
| **S2 — função essencial degradada** | Fechamento, lançamento ou relatório com erro, mas existe contorno (ex.: lançar offline, fechar depois) | Até 4 horas úteis |
| **S3 — dúvida ou defeito sem impacto no turno** | Dúvida de uso, ajuste de cadastro, erro visual, pedido de melhoria | Até 1 dia útil |

Correção definitiva pode levar mais que a primeira resposta, conforme a
causa (defeito do sistema, hospedagem, internet do local ou uso). O
suporte informa a previsão e o contorno possível enquanto corrige.

## 4. O que é emergência durante o turno (e o que não é)

É emergência (S1): o sistema inacessível para toda a equipe, comandas
impossíveis de abrir/fechar, valores visivelmente errados no fechamento
ou suspeita de acesso indevido a dados.

Não é emergência: esqueci minha senha (admin redefine; admin sem código
de recuperação é caso S2, pois exige verificação de identidade),
produto sem preço/estoque (admin ajusta), impressora do local sem papel/
desconfigurada, microfone/vibração do aparelho não suportado, dúvida de
relatório e pedido de função nova.

Contingência do bar enquanto o suporte atua: continuar lançando offline
no aparelho do garçom quando possível e anotar em papel abertura/
fechamento que não puder esperar, para lançar/regularizar depois. O
sistema não substitui esse plano B do turno.

## 5. Disponibilidade e hospedagem (situação real)

- **Não há percentual de disponibilidade garantido** nesta fase piloto.
  O serviço depende do provedor de hospedagem, da internet do bar e dos
  aparelhos da equipe.
- **Render gratuito é só teste/demonstração:** o serviço dorme após
  cerca de 15 minutos parado (demora ~1 minuto para acordar) e **os
  dados se perdem a cada reinício/novo deploy**, por não haver disco
  persistente. Bar pagante **não** opera turno de verdade nesse plano.
- **Hospedagem de produção:** a definida pelo prestador com disco
  persistente (referência: Render pago Starter + disco, ou servidor
  Oracle Cloud Always Free com o pacote de instalação/backup já
  preparado em `deploy/oracle/` — **pendente de ativação** na data deste
  rascunho; enquanto pendente, não prometer ao cliente o que depende
  dela). A troca de hospedagem será comunicada com antecedência e feita
  em janela de manutenção.
- Lançamento offline (fila no aparelho do garçom, sincronização ao
  reconectar, sem duplicar item nem baixar estoque duas vezes) cobre a
  queda de internet no salão para **lançar item em comanda conhecida**;
  login novo, abrir/fechar/juntar/transferir/cancelar, pagamentos e
  relatórios precisam de conexão.

## 6. Janelas de manutenção

- Atualizações planejadas: preferencialmente **fora do horário de
  movimento do bar** (madrugada/manhã de dia fraco), com aviso prévio
  pelos canais da seção 1 quando houver indisponibilidade esperada.
- Correção urgente de defeito grave ou de segurança pode ser aplicada
  sem aviso prévio, com comunicação logo depois.
- Antes de atualizar o servidor de produção, é gerado backup do banco
  (no pacote Oracle, a atualização faz backup prévio e tem rollback se
  a verificação de saúde falhar).

## 7. Backup e restauração (resumo)

Detalhes e responsabilidades em `docs/BACKUP-RESPONSABILIDADES.md`.
Em resumo: no servidor Oracle, backup automático diário do banco com
verificação de integridade e rotação de 14 dias; no aplicativo, o admin
do bar baixa backup/exportação JSON do próprio bar (o app alerta após
7 dias sem backup) e deve guardar cópia fora do sistema. Restauração é
feita a pedido, a partir do backup disponível mais recente, e pode
significar voltar aos dados daquele momento — lançamentos posteriores
ao backup precisam ser refeitos/regularizados pelo bar.

## 8. Comunicação de incidentes

Em incidente que afete vários bares ou a integridade/segurança dos
dados, o prestador avisa os bares afetados pelos canais oficiais assim
que tiver informação confiável: o que aconteceu, impacto, contorno e
previsão. Incidente de segurança com dados pessoais segue também
`docs/LGPD-TRATAMENTO-DADOS.md` (avaliação e, quando aplicável,
comunicação à ANPD e aos titulares pelo controlador, com apoio do
operador).

## 9. Limites do suporte

Suporte cobre uso do sistema, defeitos e acesso. Não cobre: conserto de
celular/impressora/rede do local, contabilidade/fiscal do bar (inclusive
credenciamento de NFC-e, que é do bar com seu contador), folha de
pagamento/comissão trabalhista, nem treinamento presencial fora do
combinado na implantação. Pedidos de função nova entram como sugestão,
sem prazo prometido.
