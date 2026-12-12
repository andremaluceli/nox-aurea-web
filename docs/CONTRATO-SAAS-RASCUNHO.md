# Contrato de prestação de serviço SaaS — NOX AUREA (rascunho)

> **RASCUNHO para revisão jurídica — não usar sem revisão de advogado/contador.**
>
> Este texto é um ponto de partida comercial, baseado no estado real do
> sistema na v3.1.0 (ver `README.md`, `MANUAL.md` e `VENDA.md`). Ele não
> substitui os Termos de Uso e a Política de Privacidade publicados no
> próprio sistema (`/termos` e `/privacidade`) e precisa ser harmonizado
> com eles na revisão. Campos `[PREENCHER: ...]` dependem dos dados do
> MEI do prestador; campos com `____` são preenchidos a cada contratação.

## Partes

**PRESTADOR:** [PREENCHER: razão social do MEI], CNPJ
[PREENCHER: CNPJ do MEI], com endereço em [PREENCHER: endereço do MEI],
e-mail [PREENCHER: e-mail comercial], telefone/WhatsApp
[PREENCHER: telefone/WhatsApp comercial], doravante **"NOX AUREA"**.

**CONTRATANTE:** ____ (razão social/nome do bar), CNPJ/CPF ____,
endereço ____, e-mail ____, telefone/WhatsApp ____, representado por
____, doravante **"BAR"**.

## 1. Objeto

1.1. O NOX AUREA concede ao BAR, durante a vigência deste contrato,
acesso remoto (SaaS) ao sistema NOX AUREA de comandas para bares e casas
noturnas, na versão vigente publicada pelo prestador (referência atual:
v3.1.0), para uso no estabelecimento contratado, sem transferência de
propriedade do software, do código-fonte ou da marca.

1.2. Funcionalidades compreendidas, conforme a versão vigente:
comandas (abertura, lançamento de itens, transferência, junção,
cancelamento com motivo e fechamento), perfis de acesso (cláusula 3),
estoque e inventário, clientes e fiado com limite, divisão de conta e
pagamento misto/parcial, comissão do garçom ("Minhas Vendas"),
dashboard, relatórios e exportação CSV, cardápio público com QR por
bar, lançamento offline no aparelho do garçom com sincronização ao
reconectar, impressão de recibo/ticket 80 mm pelo navegador, backup e
exportação dos dados do próprio bar e ajuda dentro do aplicativo.

1.3. **Limites expressos do objeto hoje** — não estão incluídos, salvo
aditivo escrito em contrário:

- **NFC-e própria:** o sistema tem estrutura de integração desativada
  sem credenciais. Emitir nota de verdade exige, por bar e por conta do
  BAR: contador, certificado digital A1, credenciamento na SEFAZ do
  estado, CSC/ID do CSC e conta paga num provedor de emissão, com
  homologação prévia. Falha de emissão nunca impede o fechamento da
  comanda. Enquanto isso não estiver contratado e homologado, o NOX
  AUREA **não emite documento fiscal** e não substitui as obrigações
  fiscais do BAR.
- **TEF/maquininha:** não há integração com terminal de cartão; as
  formas Pix/Dinheiro/Débito/Crédito/Fiado são apenas **registradas**
  no fechamento. Receber o pagamento é responsabilidade do BAR e dos
  seus meios de pagamento.
- **Impressão:** é feita **pelo navegador** do aparelho (impressora que
  o navegador enxerga, Bluetooth/Wi-Fi configurada no aparelho, ou
  PDF). Não há, hoje, impressão direta em impressora térmica de rede/USB
  (ESC/POS).
- **Delivery/pedido pelo cliente:** não há delivery, integração com
  aplicativos de entrega nem pedido feito pelo cliente no celular; o
  cardápio público é somente consulta de produtos e preços.
- Equipamentos (celulares, impressora, rede/internet do local) e a
  conexão do BAR não fazem parte do objeto.

1.4. O prestador pode evoluir o sistema (correções, melhorias e novas
funções) sem que isso altere o preço durante o período já pago.
Funcionalidade relevante removida ou alterada de forma que prejudique o
uso contratado será comunicada com antecedência razoável.

## 2. Acesso, implantação e período de teste

2.1. O acesso é feito pela internet, no navegador do celular/computador
(PWA instalável quando o navegador oferece), no endereço informado pelo
prestador, com login individual por pessoa. O login é único no sistema
e identifica o estabelecimento; cada bar enxerga somente os próprios
dados (isolamento por estabelecimento).

2.2. Na implantação, o prestador provisiona o estabelecimento e o
usuário administrador inicial; o BAR define a própria senha (não existe
senha padrão) e recebe o código de recuperação do admin, que deve ser
guardado em local seguro. O BAR é responsável por cadastrar produtos,
preços e estoque (ou conferir o cardápio inicial), criar os usuários da
equipe e treinar a equipe, com apoio do manual e da ajuda no aplicativo.

2.3. Período de teste (trial), se combinado: ____ dias corridos a partir
do provisionamento (referência comercial atual: 14 dias). Ao vencer sem
contratação, o acesso é bloqueado com mensagem ao usuário, **sem apagar
os dados**; a reativação restabelece o acesso. A demonstração pública
um-clique (que expira e é apagada em 2 horas) não é período de teste nem
serve para operar turno real.

## 3. Perfis de acesso

O sistema trabalha com quatro perfis, com permissões verificadas no
servidor:

- **PORTARIA:** abre e consulta comandas; não lança, não cancela, não
  fecha e não vê relatórios/estoque.
- **GARÇOM:** lança itens (inclusive offline, com fila no aparelho),
  consulta comandas e vê somente as próprias vendas/comissão; não abre,
  não cancela e não fecha comandas.
- **CAIXA:** abre, fecha, cancela e transfere comandas, opera
  clientes/fiado e relatórios operacionais; não lança itens nem
  administra produtos/usuários.
- **ADMINISTRADOR:** acesso completo ao próprio bar (produtos, usuários,
  configurações, relatórios, backup/exportação).

O BAR define quem recebe cada perfil, deve criar um login por pessoa
(sem compartilhar senha), desativar quem sair da equipe e é responsável
pelos atos praticados com os logins do seu estabelecimento.

## 4. Preço, pagamento e reajuste

4.1. Assinatura mensal piloto: **R$ ____ por mês por estabelecimento**,
dentro da faixa piloto conhecida de **R$ 79,90 a R$ 99,90/mês**, sem taxa
de implantação, salvo combinação escrita em contrário. O valor fechado
nesta cláusula é o que vale para o BAR.

4.2. Vencimento todo dia ____ de cada mês, por ____ (Pix/boleto/outro),
para [PREENCHER: dados bancários/chave Pix do MEI]. O prestador emite o
documento fiscal/recibo correspondente conforme o seu enquadramento —
confirmar com o contador na revisão deste rascunho.

4.3. Atraso: o prestador avisará o BAR; persistindo o atraso por mais de
____ dias corridos após o vencimento e o aviso, o acesso poderá ser
suspenso (login bloqueado, dados preservados) até a regularização.
Suspensão por inadimplência não apaga dados e não dispensa o pagamento
do período já utilizado.

4.4. Reajuste: no máximo uma vez a cada 12 meses, pela variação de
índice oficial de inflação (IPCA ou substituto), com aviso prévio de
pelo menos 30 dias. Mudança de faixa de preço fora desse reajuste (ex.:
fim do preço piloto) só vale com aviso prévio de pelo menos 30 dias e
dá ao BAR o direito de cancelar sem multa antes da vigência do novo
valor.

## 5. Prazo e cancelamento

5.1. Prazo indeterminado, com cobrança mensal, a partir de ____.
Qualquer parte pode cancelar a qualquer tempo, por escrito (e-mail ou
mensagem ao canal oficial), com efeito ao fim do período mensal já pago,
sem multa rescisória. Valores de período já iniciado e utilizado não
são devolvidos, salvo acordo escrito ou falha grave do prestador.

5.2. Encerrado o contrato, aplica-se o processo de exportação e
exclusão descrito em `docs/ENCERRAMENTO-EXPORTACAO.md`: janela para o
BAR exportar os próprios dados em JSON, seguida de exclusão do
estabelecimento, observadas as retenções legais aplicáveis.

## 6. Obrigações do prestador

- Manter o sistema acessível pela internet, com isolamento de dados
  entre estabelecimentos e permissões por perfil verificadas no servidor.
- Cuidar da hospedagem contratada e das rotinas de backup do servidor
  descritas em `docs/BACKUP-RESPONSABILIDADES.md`, sem promessa de
  disponibilidade absoluta (ver cláusula 9 e
  `docs/POLITICA-SUPORTE-DISPONIBILIDADE.md`).
- Prestar suporte nos canais e horários da política de suporte vigente.
- Corrigir defeitos do sistema em prazo compatível com a severidade,
  conforme a política de suporte.
- Não usar os dados do BAR para finalidade estranha à prestação do
  serviço e tratá-los conforme a cláusula 8 (LGPD).

## 7. Obrigações do BAR

- Pagar a assinatura nos prazos combinados e manter dados cadastrais e
  de contato atualizados.
- Manter logins individuais, senhas sob sigilo, código de recuperação
  do admin guardado e equipe treinada; desativar usuários desligados.
- Conferir produtos, preços, estoque inicial, taxa de serviço e
  comissão configurados; o sistema calcula sobre o que o BAR cadastra.
- Manter internet e aparelhos adequados no local e plano de contingência
  do próprio turno (ex.: anotação manual) para eventual indisponibilidade.
- Baixar e guardar fora do sistema, com a frequência combinada, o backup/
  exportação dos próprios dados (o aplicativo alerta quando passam mais
  de 7 dias sem backup gerado pelo admin).
- Cumprir suas obrigações fiscais, trabalhistas e de consumidor,
  inclusive emissão de documento fiscal por meio próprio enquanto a
  NFC-e não estiver ativa e homologada (cláusula 1.3), e a relação com
  seus funcionários (comissão exibida pelo sistema é cálculo de apoio,
  não folha de pagamento).

## 8. LGPD e propriedade dos dados

8.1. **Os dados operacionais do bar são do BAR** (produtos, comandas,
clientes, fiado, relatórios e histórico do seu estabelecimento). O
prestador não adquire propriedade sobre eles e só os trata para prestar
o serviço.

8.2. Para fins da Lei nº 13.709/2018 (LGPD), em regra o **BAR é o
controlador** dos dados pessoais de seus clientes e funcionários
inseridos no sistema e o **NOX AUREA é o operador**, que trata esses
dados conforme as instruções do BAR e este contrato, nos termos de
`docs/LGPD-TRATAMENTO-DADOS.md`. Dados cadastrais do próprio BAR e de
contato para cobrança são tratados pelo prestador como controlador.

8.3. O BAR é responsável pela base legal e pela veracidade dos dados que
insere (inclusive CPF de cliente, quando cadastrado para fins fiscais) e
por atender os titulares; o prestador apoia tecnicamente, inclusive com
exportação completa dos dados do estabelecimento pelo admin.

## 9. Disponibilidade, suporte e limites técnicos

9.1. O serviço depende da hospedagem e da internet; **não há SLA de
disponibilidade garantido** neste rascunho. Canais, horários, severidades
e prazos-alvo (não garantidos) estão em
`docs/POLITICA-SUPORTE-DISPONIBILIDADE.md`, que integra este contrato.

9.2. O lançamento offline do garçom reduz o impacto de queda de internet
no salão (fila no aparelho, sincronização ao reconectar, sem duplicar),
mas login novo, abertura/fechamento de comanda, pagamentos e relatórios
exigem conexão.

9.3. O BAR reconhece os limites da cláusula 1.3 e que bar pagante não
deve operar em hospedagem gratuita de teste que dorme e apaga dados em
reinício (ex.: plano gratuito do Render) — a hospedagem de produção é a
definida pelo prestador conforme a política de suporte/disponibilidade.

## 10. Responsabilidade e limites de indenização

10.1. Cada parte responde pelos danos diretos que causar à outra por
descumprimento deste contrato, na forma da lei.

10.2. Na máxima extensão permitida em lei e a confirmar na revisão
jurídica, a responsabilidade total do prestador por reclamações ligadas
ao serviço fica limitada ao total das mensalidades pagas pelo BAR nos
____ meses anteriores ao fato (sugestão de partida proporcional ao
preço piloto: 3 meses), excluídos lucros cessantes e danos indiretos,
salvo dolo, culpa grave, violação de dados pessoais por falha do
prestador ou hipótese em que a lei não admita limitação.

10.3. O prestador não responde por: dados inseridos incorretamente pelo
BAR, preços/estoque/comissão mal configurados, compartilhamento de
senha ou uso indevido de login do BAR, falha de internet/equipamentos
do local, indisponibilidade de terceiros (hospedagem, provedor de
NFC-e, meios de pagamento) fora do seu controle, nem por obrigações
fiscais/trabalhistas do BAR.

10.4. Nada nesta cláusula afasta direitos que a lei assegure e que não
possam ser afastados por contrato.

## 11. Propriedade intelectual e confidencialidade

O software, a marca NOX AUREA, telas, textos e documentação pertencem ao
prestador ou a seus licenciantes. O BAR não pode copiar, revender,
sublicenciar, descompilar ou dar acesso a terceiros fora da sua equipe.
Cada parte manterá sigilo sobre informações confidenciais da outra a que
tiver acesso em razão do contrato.

## 12. Disposições gerais

12.1. Alterações deste contrato e dos documentos que o integram
(política de suporte, backup, LGPD e encerramento/exportação, em
`docs/`) serão comunicadas com antecedência razoável; alteração que
piore de forma relevante as condições do BAR dá direito a cancelar sem
multa antes da vigência.

12.2. Comunicações oficiais: para o prestador, [PREENCHER: e-mail
comercial]; para o BAR, o e-mail/WhatsApp informado nas Partes.

12.3. Foro: [PREENCHER: foro — comarca/UF], ressalvado foro legal
obrigatório aplicável.

Local e data: ____, ____/____/____.

Assinaturas: ______________________ (NOX AUREA) · ______________________ (BAR)
