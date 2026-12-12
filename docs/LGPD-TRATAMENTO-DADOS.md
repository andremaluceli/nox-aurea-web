# LGPD — tratamento de dados no NOX AUREA (rascunho)

> **RASCUNHO para revisão jurídica — não usar sem revisão de advogado/contador.**
>
> Documento de trabalho para harmonizar com `/termos` e `/privacidade`
> do próprio sistema (hoje com campos `[PREENCHER: ...]` do operador).
> Descreve o tratamento como ele é na v3.1.0; bases legais e prazos
> precisam de confirmação na revisão.

## 1. Papéis

- **BAR (estabelecimento contratante) = controlador** dos dados
  pessoais de seus clientes e funcionários inseridos no sistema: é o
  bar que decide coletar, para quê e por quanto tempo (ex.: cadastrar
  cliente para fiado, criar login de funcionário, registrar comissão).
- **NOX AUREA (prestador) = operador** desses dados: trata somente para
  prestar o serviço contratado (hospedar, processar comandas, gerar
  relatórios, backup e suporte), conforme as instruções do bar e o
  contrato. Não vende dados, não usa para publicidade própria e não
  cruza dados entre bares.
- Dados cadastrais do próprio bar e de contato/cobrança (razão social,
  CNPJ, e-mail, telefone do contratante) são tratados pelo prestador
  como **controlador**, para contratar, cobrar e prestar suporte.
- **Encarregado (DPO) do prestador:** [PREENCHER: nome do encarregado],
  contato [PREENCHER: e-mail do encarregado]. Operação pequena: pode ser
  o próprio dono do MEI, se a revisão confirmar o enquadramento — mas o
  canal precisa existir e responder.

## 2. Dados tratados pelo sistema

Somente o necessário para operar comandas — sem coleta oculta:

| Grupo | Dados | Observação |
|---|---|---|
| Usuários da equipe | Nome, login, perfil, taxa de comissão, ativo/inativo, tentativas/bloqueio, favoritos/recentes do garçom | Senha **nunca em texto puro**: hash PBKDF2 (120.000 iterações, salt por usuário). Código de recuperação do admin também só como hash |
| Sessões | Token de sessão, usuário, estabelecimento, criação | Sessão expira em 12 horas; trocar/redefinir senha encerra as outras sessões |
| Comandas e itens | Tipo (mesa/quarto/balcão/cliente), nome/identificação informada, observação, horários, itens, valores em centavos, quem lançou/abriu/fechou, forma de pagamento registrada, taxa/desconto | Nome do cliente na comanda é o que a equipe digita — orientar a não registrar dado sensível desnecessário na observação |
| Clientes e fiado | Nome, telefone (se cadastrado), CPF (se cadastrado, p/ fins fiscais/NFC-e), limite de fiado, débitos e baixas | CPF é opcional no cadastro; só coletar se houver finalidade |
| Auditoria/histórico | Data/hora e texto do evento (abertura, lançamento, cancelamento com motivo, fechamento, backup, exportação etc.), por estabelecimento | Serve para conferir o turno e investigar divergência |
| Fila offline (no aparelho) | Lançamento pendente com comanda, produto, quantidade, opção/observação, horário e login de quem lançou, guardado no celular até sincronizar | Só sincroniza com o mesmo login; sair da conta não apaga a fila |
| Estabelecimento | Nome, slug do cardápio público, trial/ativo, aceite de termos (data/versão), configurações da casa | Cardápio público expõe só nome do bar e produtos ativos (nome/categoria/preço) — sem estoque, custo ou dado interno |
| NFC-e (se ativada pelo bar) | Configuração do provedor (token/CSC mascarados na leitura), chave/protocolo/URL da nota quando emitida | Desativada sem credenciais do bar; ver contrato, cláusula 1.3 |

Não há, hoje: rastreamento publicitário, venda/compartilhamento de dados
para marketing, biometria nem coleta de localização dos usuários.

## 3. Finalidades e bases legais (a confirmar na revisão)

- Operar comandas, estoque, caixa, fiado e comissão do bar —
  execução do contrato com o bar e, perante clientes/funcionários do
  bar, as bases que o **bar controlador** definir (execução de
  contrato, legítimo interesse, obrigação legal/trabalhista/fiscal,
  conforme o caso).
- Segurança (login, bloqueio após tentativas, auditoria, backup) —
  legítimo interesse e cumprimento de obrigação de segurança da LGPD.
- Cobrança da assinatura e suporte — execução do contrato com o bar.
- Demonstração pública: tenant isolado de exemplo, expirado e apagado
  em 2 horas; não deve receber dado real de cliente/funcionário.

## 4. Segurança (medidas existentes hoje)

- Senhas com hash PBKDF2 + salt; sem senha padrão; troca obrigatória da
  senha provisória no primeiro acesso; bloqueio de 15 minutos após 3
  senhas erradas; limitação de tentativas por IP no login/recuperação.
- Permissões por perfil verificadas **no servidor** em cada operação
  (portaria/garçom/caixa/admin — ver contrato, cláusula 3).
- **Isolamento por estabelecimento:** toda consulta filtra pelo bar do
  usuário autenticado; tentar acessar dado de outro bar responde "não
  encontrado", sem vazar existência. Backup/exportação e restauração
  alcançam somente o próprio bar.
- Sessões com expiração, encerramento ao redefinir senha e login com
  mensagem genérica (não revela se o login existe).
- Acesso de administração do sistema (super-admin) protegido por
  segredo longo em variável de ambiente, fora do código e dos logs;
  sem o segredo, essas rotas nem existem para o cliente.
- Backup com verificação de integridade e rotação no servidor, e
  backup/exportação JSON pelo admin do bar (ver
  `docs/BACKUP-RESPONSABILIDADES.md`). Arquivo de backup/exportação
  contém hashes e segredos de configuração: tratar como sigiloso.
- Acesso ao sistema de produção somente via HTTPS na hospedagem
  publicada; segredos de configuração (ex.: token de NFC-e) mascarados
  na leitura pela tela.

Medidas reduzem risco, não eliminam: senha compartilhada pela equipe,
celular desbloqueado no balcão e arquivo de backup enviado em grupo
aberto continuam sendo risco do bar, a ser tratado com orientação e
login individual.

## 5. Direitos do titular e como atender

Titulares (clientes e funcionários do bar) exercem direitos da LGPD
(confirmação, acesso, correção, eliminação quando cabível, informação
sobre compartilhamento etc.) **perante o bar controlador**, que conhece
a pessoa e a finalidade. Fluxo prático:

1. Titular pede ao bar (canal que o bar divulgar aos seus clientes/
   funcionários).
2. Bar atende com as ferramentas do sistema: consultar/corrigir cadastro
   de cliente e usuário, desativar usuário desligado, exportar os dados
   do estabelecimento (admin) e, quando for o caso de eliminação,
   solicitar apoio ao prestador pelo canal do encarregado.
3. Prestador, como operador, apoia tecnicamente em prazo razoável e não
   responde ao titular no lugar do bar, salvo determinação legal ou da
   ANPD.

Limites legítimos: dado necessário para obrigação fiscal/trabalhista do
bar, exercício de direitos em processo ou registro de auditoria de
operação já realizada pode precisar ser mantido pelo prazo legal
aplicável, mesmo após pedido de eliminação — decisão do controlador com
orientação jurídica/contábil.

## 6. Retenção

- Dados do bar: mantidos enquanto o contrato estiver vigente e o
  estabelecimento ativo. Trial vencido/desativado bloqueia o acesso
  **sem apagar** os dados, para permitir reativação/exportação.
- Encerramento: janela de exportação e depois exclusão do
  estabelecimento, conforme `docs/ENCERRAMENTO-EXPORTACAO.md`,
  ressalvadas retenções legais e cópias em backup que expiram pela
  rotação (14 dias no servidor Oracle).
- Demonstrações: apagadas automaticamente ao expirar (2 horas).
- Sessões: expiram em 12 horas. Registros de backup/auditoria seguem a
  vida do estabelecimento.

## 7. Subprocessadores e compartilhamento

Para prestar o serviço, o prestador usa terceiros de infraestrutura,
que tratam dados apenas como operadores/suboperadores:

- **Hospedagem do servidor/banco:** [PREENCHER: provedor de hospedagem
  de produção vigente — ex.: Render ou Oracle Cloud] (confirmar e manter
  atualizado; plano gratuito de teste não é produção).
- **Provedor de NFC-e:** somente se o bar ativar, com conta e
  credenciais do próprio bar — nesse caso, dados da nota (itens,
  valores, CPF do cliente quando informado) vão ao provedor escolhido
  pelo bar.
- Não há compartilhamento para publicidade. Autoridade pública: somente
  mediante obrigação legal/ordem válida, com comunicação ao bar quando
  a lei permitir.

Mudança relevante de subprocessador será comunicada aos bares com
antecedência razoável.

## 8. Incidentes de segurança

Suspeita ou confirmação de acesso indevido, vazamento ou perda de dados
pessoais: o prestador investiga, contém, preserva evidências e avisa os
bares afetados sem demora injustificada, com o que se sabe de natureza,
dados envolvidos e medidas tomadas, para o bar controlador avaliar
comunicação à ANPD e aos titulares nos prazos da LGPD. O bar, por sua
vez, avisa o prestador ao perceber acesso estranho (login desconhecido,
valor alterado sem explicação) pelo canal de emergência do suporte.

## 9. Contato

- Encarregado do prestador: [PREENCHER: nome do encarregado] —
  [PREENCHER: e-mail do encarregado]
- Prestador: [PREENCHER: razão social do MEI], CNPJ
  [PREENCHER: CNPJ do MEI], [PREENCHER: endereço do MEI]
