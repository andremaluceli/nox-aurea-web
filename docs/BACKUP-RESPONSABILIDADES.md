# Backup e responsabilidades — NOX AUREA (rascunho)

> **RASCUNHO para revisão jurídica — não usar sem revisão de advogado/contador.**
>
> Quem faz o quê para os dados do bar não se perderem, sem promessa
> absoluta: backup reduz o risco, não elimina. Baseado no que o sistema
> já faz na v3.1.0 e no pacote de servidor em `deploy/oracle/`.

## 1. As três camadas de backup

| Camada | Quem faz | O que é | Frequência |
|---|---|---|---|
| 1. Backup automático do servidor | Prestador (NOX AUREA) | Cópia do banco SQLite inteiro (todos os bares) no servidor Oracle | Diária |
| 2. Backup manual no aplicativo | Admin do bar | Arquivo JSON só do próprio bar, baixado no app | Recomendado semanal e antes de mudanças grandes; o app alerta se passar de 7 dias |
| 3. Cópia externa | Bar (e prestador, quando configurado) | Guardar o arquivo da camada 2 fora do celular/servidor (nuvem, e-mail, HD) | A cada download |

Nenhuma camada sozinha basta: a camada 1 protege contra falha do
servidor/banco, mas fica no mesmo servidor; a camada 2/3 coloca uma
cópia na mão do dono do bar, fora da infraestrutura do prestador.

## 2. Camada 1 — backup automático diário no servidor Oracle

Quando o servidor Oracle estiver ativo (pacote em `deploy/oracle/`,
**pendente de ativação** na data deste rascunho), vale o seguinte, já
implementado nos scripts:

- Timer do sistema roda o backup **todo dia** (com pequeno atraso
  aleatório e recuperação se o servidor estava desligado na hora).
- A cópia é consistente mesmo com o aplicativo rodando (comando
  `.backup` do SQLite) e passa por **verificação de integridade**
  (`PRAGMA integrity_check`); cópia reprovada é descartada e o erro é
  registrado, não vira backup "válido".
- Arquivo compactado, com permissão restrita, em pasta protegida do
  servidor; **rotação de 14 dias** (backups mais antigos são apagados).
- Antes de cada atualização do sistema no servidor, um backup adicional
  é gerado; se a atualização falhar na verificação de saúde, há rollback.
- **Cópia para fora da VM é opcional e precisa ser configurada:** se
  houver destino externo configurado (ex.: armazenamento de objetos via
  rclone), o backup do dia também é copiado para lá. Sem essa
  configuração, os 14 dias de backup moram no mesmo servidor — perda
  total da VM pode levar banco e backups juntos. Configurar a cópia
  externa é recomendação forte antes de escalar o número de bares.

Enquanto a produção estiver em outra hospedagem (ex.: Render pago com
disco persistente), o prestador mantém rotina equivalente de cópia do
banco e informa o bar, a pedido, qual é a rotina vigente. **Plano
gratuito do Render não tem disco persistente e apaga os dados em
reinício/deploy — não é hospedagem de produção nem tem backup que
compense isso.**

## 3. Camada 2 — backup manual pelo admin no aplicativo

- Na área de relatórios, o **admin do bar** baixa o backup em um clique:
  arquivo **JSON (formato v3, valores em centavos) somente do próprio
  bar** — produtos, comandas, itens, histórico/auditoria, configurações,
  usuários, clientes/fiado, pagamentos, baixas de fiado, registro de
  backups, chaves da fila offline e favoritos dos garçons.
- Cada backup gerado fica **registrado** (data, quem gerou, tamanho) e o
  aplicativo mostra **alerta ao admin se o último backup tiver mais de
  7 dias** ou se nunca houve backup.
- A **exportação completa** (LGPD), também só do admin, é o mesmo
  conteúdo mais metadados da exportação. Atenção: backup/exportação
  contém **hashes de senha e segredos de configuração** (ex.: token de
  NFC-e, quando configurado) — guardar como documento sigiloso, nunca
  enviar para grupo aberto nem deixar em celular compartilhado.
- Restaurar pelo aplicativo **sobrescreve somente o próprio bar** (nunca
  outro estabelecimento) e exige o arquivo baixado; backups antigos
  (v1 em reais, v2) também restauram, convertidos. Restauração é ação
  destrutiva sobre o estado atual: baixar um backup novo antes de
  restaurar um antigo.

## 4. Camada 3 — cópia externa (recomendação ao bar)

Baixar o backup e deixar só no celular não é cópia externa. O bar deve
guardar o arquivo em pelo menos um lugar fora do aparelho e fora do
sistema: nuvem pessoal do dono, e-mail para si mesmo ou HD/pen drive
guardado. Sugestão de rotina simples: toda segunda-feira (ou no
fechamento da semana), admin baixa o backup e salva na nuvem com a data
no nome. Custa minutos e é a cópia que sobrevive a qualquer problema do
prestador, inclusive encerramento do serviço.

## 5. Restauração testável

Backup que nunca foi restaurado é hipótese, não garantia. Compromissos
de trabalho (metas operacionais, não SLA):

- Prestador: testar periodicamente a restauração do backup do servidor
  em ambiente separado (subir o banco copiado e conferir abertura e
  contagens), e após qualquer mudança na rotina de backup.
- Bar: ao baixar o backup, conferir que o arquivo baixou inteiro
  (tamanho maior que zero, abre como texto/JSON). Em caso de dúvida,
  pedir ao suporte uma restauração de teste combinada — nunca testar
  restaurando por cima do bar em operação sem backup atual em mãos.
- Em restauração real, o ponto de retorno é o backup disponível mais
  recente e íntegro; o que foi lançado depois dele precisa ser refeito
  ou regularizado pelo bar (anotações do turno, fila offline ainda nos
  aparelhos e comprovantes ajudam nessa reconstrução).

## 6. O que acontece em perda de dados

- **Falha do servidor/banco:** prestador restaura o backup automático
  mais recente íntegro e comunica os bares afetados (janela de perda =
  tempo desde o último backup, em regra até 24 horas na camada 1).
- **Erro humano do bar** (excluiu/restaurou errado, cadastrou por cima):
  restauração a partir do backup JSON do próprio bar, se houver arquivo
  anterior ao erro; sem arquivo, pode não haver volta.
- **Aparelho perdido/quebrado:** dados do servidor não se perdem;
  lançamentos ainda na fila offline daquele aparelho e nunca
  sincronizados podem se perder com ele.
- **Hospedagem gratuita de teste:** perda em reinício/deploy é
  comportamento conhecido e avisado; não gera direito a restauração do
  que nunca teve disco persistente.
- Em qualquer perda relevante, o prestador comunica o que se perdeu,
  qual backup foi usado e o que o bar precisa regularizar, sem esconder
  a janela de perda.

## 7. Responsabilidade compartilhada (sem promessas absolutas)

- **Prestador:** manter a rotina automática da camada 1 funcionando
  quando o servidor Oracle estiver ativo (ou equivalente na hospedagem
  de produção), verificar integridade, manter a rotação, proteger o
  acesso ao servidor e aos backups, testar restauração e comunicar
  incidentes.
- **Bar:** baixar e guardar fora do sistema o backup/exportação do
  próprio bar com a frequência combinada, proteger esse arquivo (contém
  hashes e segredos), manter logins individuais e avisar o suporte ao
  primeiro sinal de problema.
- Nenhuma parte promete perda zero: desastre simultâneo do servidor e
  das cópias, por exemplo, pode tornar dados irrecuperáveis. É
  exatamente por isso que as camadas 2 e 3 existem — e por que a cópia
  externa do servidor (seção 2) deve ser configurada. Limites de
  indenização seguem o contrato (`docs/CONTRATO-SAAS-RASCUNHO.md`).
