# Planos e preços — Analizi

> Revisão de 29/11/2026 (substitui o rascunho de 18/11). Cards no GitHub: planos em #23 (#19–#22), parceiros e indicação em #109. Valores de infraestrutura são estimativas com câmbio de R$ 5,80/US$ e devem ser revisados com o uso real.

## Planos

| | **Descoberta** | **Evolução** | **Portfólio** | **Sob Medida: Rede** | **Sob Medida: Grupo** |
|---|---|---|---|---|---|
| Identificador | `essential` | `growth` | `portfolio` | `custom_network` | `custom_group` |
| Para quem | consultório, autônomo, serviço local | negócio que investe em anúncios ou conteúdo | 2 a 5 marcas ou sites próprios | redes e franquias | grupos grandes |
| Mensal | **R$ 39,90** | **R$ 69,90** | **R$ 129,90** | **R$ 499,90** | **R$ 899,90** |
| Anual (2 meses grátis) | R$ 399 (≈ R$ 33,25/mês) | R$ 699 (≈ R$ 58,25/mês) | R$ 1.299 (≈ R$ 108,25/mês) | R$ 4.999 | R$ 8.999 |
| Sites | 1 | 1 | 2, + **site extra a R$ 54,90/mês** (R$ 549/ano) até 5 | até 10 | até 20 |
| Visitas/mês | 5 mil | 15 mil | 25 mil por site | 250 mil (soma) | 500 mil (soma) |
| Eventos brutos | 90 dias | 90 dias | 90 dias | 60 dias | 60 dias |
| Resumos diários (`daily_metrics`) | 24 meses | 24 meses | 24 meses | 24 meses | 24 meses |
| Destinatários do relatório | 1 | 3 | 5 por site | sob medida | sob medida |
| Na landing | Sim | Sim, em destaque (“Mais escolhido”) | Sim | Só “Fale com a gente” | Só “Fale com a gente” |

- **Evolução:** R$ 69,90 deixa R$ 30 de distância do Descoberta, justificados pelos recursos do plano (abaixo), já que o público do Descoberta quase nunca chega ao limite de 5 mil visitas.
- **Portfólio:** R$ 129,90 fica R$ 9,90 abaixo de dois Evolução (R$ 139,80), com mais visitas por site, exportação e equipe. Com 5 sites: R$ 129,90 + 3 × R$ 54,90 = **R$ 294,60**.
- **Sob Medida:** contrato anual, desconto máximo de 15% na negociação, banco D1 próprio. Acima de 20 sites ou 500 mil visitas: proposta individual. **A faixa Agência (R$ 249,90, até 5 sites) saiu:** saía mais barata por site do que a comissão de parceiro. Quem tem de 3 a 5 sites próprios usa o Portfólio com sites extras; quem atende clientes usa o programa de parceiros.

## Recursos por plano

| Recurso | Descoberta: “o que aconteceu” | Evolução: “o que fazer” | Portfólio | Rede / Grupo |
|---|---|---|---|---|
| Painel completo, Rastreador Analizi ou GA4 | ✅ | ✅ | ✅ | ✅ |
| Relatório semanal por e-mail (#118) | resumo: números e 1 destaque, com trecho bloqueado | completo, com análise da IA | completo, com análise da IA | completo, com análise da IA |
| Pergunte à IZI, 100 perguntas/mês por site (#117) | prévia bloqueada | ✅ | ✅ | ✅ |
| Metas e alertas no painel (#79) | — | ✅ | ✅ | ✅ |
| Mapa de calor e profundidade de rolagem | — | ✅ | ✅ | ✅ |
| Exportação de dados, equipe, troca rápida entre sites | — | — | ✅ | ✅ |
| Marca própria e link do cliente (#80) | só na revenda de parceiro | só na revenda de parceiro | só na revenda de parceiro | — |

**Fora dos planos por enquanto:** relatório pelo WhatsApp (#77, custo por mensagem), comparação com o segmento (#78, sem dados suficientes no início) e relatório diário (custo de envio). Os alertas são só no painel, sem e-mail.

Os recursos de cada plano são checados no servidor (#28), nunca pelo navegador.

## Teste grátis

- **7 dias em todos os planos**, sem cartão. Um teste mais longo daria dados de graça por mais tempo, o que pesa com volume alto de testes.
- Quem conecta o GA4 vê o histórico já no primeiro dia.
- Quem usa o Rastreador Analizi recebe um primeiro relatório no 6º dia do teste (#119).
- Avisos de fim do teste por e-mail (#47).

## Definição de “visita”

Uma visita é uma **sessão**: o mesmo visitante, no mesmo site, com no máximo 30 minutos sem atividade. As visualizações de página dentro da sessão não contam separadamente. É o que o cliente entende por “visita” e evita penalizar sites com muitas páginas.

## Quando o limite for ultrapassado

- **Nunca parar de coletar** imediatamente: perder dados é o pior cenário para o cliente.
- Avisar por e-mail e no painel quando o uso chegar a 80% e a 100%.
- Tolerância de até 120% no mês sem cobrança extra.
- Se o limite for ultrapassado por 2 meses seguidos, sugerir a mudança de plano; depois de 150%, pausar a coleta até o upgrade ou o próximo ciclo.
- Site extra do Portfólio tem 25 mil visitas, como os outros; no Rede e no Grupo as visitas são somadas entre os sites.

## Programa de parceiros (#109)

Canal principal de vendas: quem cria sites, freelancers de redes sociais e anúncios, agências pequenas. Eles já têm a carteira de clientes e instalam o código no site, que é a parte mais difícil da venda.

### Níveis

| Plano do cliente | Comissão (indicação) ou desconto (revenda) |
|---|---|
| Descoberta | **20% fixo** (com 15%, a comissão seria só R$ 5,99 e não animaria o parceiro) |
| Evolução, Portfólio e sites extras | **15%** (1 a 9 clientes ativos) · **20%** (10 a 29) · **25%** (30 ou mais) |
| Rede e Grupo | **15% fixo** sobre o valor fechado (já com desconto), só no modo indicação |

Todo cliente ativo conta para o nível. O nível é recalculado todo mês.

### Dois modos, mesma conta

- **Indicação:** o cliente paga o Analizi; a comissão cai direto na conta do parceiro pelo **split** do provedor de pagamento.
- **Revenda:** o parceiro paga o Analizi com o desconto do nível, numa cobrança única com vários sites, e cobra o cliente como quiser. Marca própria e link do cliente (#80) só existem neste modo.

Comissão e desconto são o mesmo número: para o Analizi o lucro é igual nos dois modos, e o parceiro não ganha nada trocando de modo ou contratando um plano maior para revender. Rede e Grupo não têm marca própria nem link do cliente, então não servem de atalho para revenda (sem exigência de mesmo CNPJ).

### Regras

- Parceiro precisa de CNPJ (MEI serve) e emite nota da comissão; aprovação manual no admin (#17).
- Cliente vinculado ao parceiro desde o cadastro, gravado pelo servidor; troca só pelo admin, a pedido do cliente.
- Comissão só sobre pagamento confirmado; estorno desconta; nada sobre o período de teste.
- Sem comissão sobre o próprio negócio.
- 6 meses sem nenhum cliente ativo desativa o parceiro (os clientes continuam).
- Começar com 5 a 10 parceiros chamados pessoalmente antes de automatizar níveis e painel.

## Indicação de usuário (#83)

Indicação passiva, sem responsabilidade para o cliente. Todo cliente pagante tem um link e um código.

- **Quem entra pelo link paga o Evolução pelo preço do Descoberta (R$ 39,90) nos 3 primeiros meses.** Do 4º mês em diante, R$ 69,90, ou muda para o Descoberta.
- Quem indica não ganha nada nesta versão.
- Só conta nova, uma vez por negócio, só no plano mensal; o link só funciona enquanto quem indicou está pagando.
- Não soma com parceiro: se houver link de parceiro, vale o do parceiro.
- Aviso 7 dias antes de acabar o desconto.
- **Por que 3 meses:** códigos vazam para sites de cupom. Com prazo, o vazamento custa no máximo R$ 90 por cliente; sem prazo, todo mundo pagaria R$ 39,90 pelo Evolução.
- Implementação: cupom no provedor de R$ 30 de desconto por 3 cobranças.
- O rodapé “Feito com Analizi” no relatório semanal leva o link do cliente (#116).

## Perspectiva de custos

### Custos fixos (independentes do número de clientes)

Depois da migração para o D1 (#24) não há mais Supabase.

| Item | R$/mês |
|---|---|
| Cloudflare Workers Paid (inclui D1, Workers AI e coletor) | ~29 |
| Envio de e-mail (Cloudflare Email Service, #42) | depende do volume; baixo com o volume abaixo |
| Domínio e outros | ~30 |
| **Total** | **≈ R$ 60–100** |

### Custo por cliente no pior caso

Premissas pessimistas: **15 eventos por visita**, **4 escritas de linha por evento** (depois da migration 0026), limite de visitas usado inteiro, taxa do gateway ~4% + R$ 0,40 e imposto de 15,5% (Anexo V; no Anexo III, com fator R ≥ 28%, o imposto cai para ~6% e o lucro sobe). Pagamento + imposto ≈ 19,5% do preço + R$ 0,40.

| Plano | Preço | Infra | Pagamento + imposto | **Lucro sem parceiro** |
|---|---|---|---|---|
| Descoberta | 39,90 | ~4 | ~8 | **≈ R$ 28 (70%)** |
| Evolução | 69,90 | ~9 | ~14 | **≈ R$ 47 (67%)** |
| Portfólio | 129,90 | ~30 | ~26 | **≈ R$ 74 (57%)** |
| Site extra | 54,90 | ~15 | ~11 | **≈ R$ 29 (53%)** |
| Rede | 499,90 | ~152 | ~98 | **≈ R$ 250 (50%)** |
| Grupo | 899,90 | ~299 | ~176 | **≈ R$ 425 (47%)** |

### Lucro por cliente com parceiro (R$/mês, pior caso)

| Plano | 15% | 20% | 25% |
|---|---|---|---|
| Descoberta | — | **20,02** (50%, fixo) | — |
| Evolução | 36,39 (52%) | 32,89 (47%) | 29,40 (42%) |
| Portfólio | 54,52 (42%) | 48,02 (37%) | 41,53 (32%) |
| Rede | **175,02** (35%, fixo) | — | — |
| Grupo | **290,02** (32%, fixo) | — | — |

Evolução pelo link de indicação de usuário (R$ 39,90 nos 3 primeiros meses): ≈ R$ 23 (57%).

O menor lucro, no pior caso, é de ~32% (Portfólio no nível 3 e Grupo com parceiro). Planos anuais rendem um pouco menos por mês (o preço cai ~17% e o custo fica igual).

> **Imposto e split:** se o Analizi emitir nota do valor total e repassar a comissão pelo split, o imposto incide sobre o total (como nas tabelas). Se cada parte emitir a sua nota, o imposto do Analizi cai. Confirmar com o contador junto com a escolha do provedor (#48).

### Pergunte à IZI

Cerca de 5 mil tokens de entrada (resumos diários, nunca eventos brutos) e 400 de saída por pergunta. Com Claude Haiku 5.5 (US$ 0,10 / 0,50 por milhão de tokens): ≈ R$ 0,004 por pergunta, **≈ R$ 0,40 por 100 perguntas**. O limite de 100 perguntas por mês por site mantém o custo previsível. Comparar qualidade e custo com o Workers AI, que já é usado nos insights.

### E-mail

Sem relatório diário e sem alertas por e-mail, o volume por destinatário e por site fica em: semanal (4) + avisos de limite (até 2) + ciclo de vida (teste, cobrança) ≈ **até 8 e-mails/mês**. O e-mail é um custo fixo pequeno, não por cliente. Regras para conter custo e reputação: destinatários limitados por plano, envio em lote, descadastro em um clique, SPF/DKIM/DMARC no domínio.

### Ponto de equilíbrio

Custo fixo de ~R$ 60–100/mês ÷ ~R$ 28 de lucro no Descoberta = **3 a 4 clientes Descoberta** (ou 2 Evolução).

### Riscos de custo para monitorar

1. **Limite de 10 GB por banco D1.** Um Portfólio no pior caso ocupa até ~2,7 GB em 90 dias (mais com sites extras). Particionar antes (um banco D1 por grupo de clientes; Rede e Grupo já têm banco próprio) ou reduzir a retenção bruta.
2. **Bots e picos de tráfego** inflam eventos. Filtrar bots e deduplicar antes de gravar (#60, #61).
3. **Leituras do painel e da IZI:** consultar sempre os agregados, nunca varrer os eventos brutos.
4. **Vazamento do código de indicação:** limitado pelos 3 meses e por uma indicação por negócio.

## Requisitos para o provedor de pagamento (#48)

- Pix, boleto e cartão recorrente.
- **Split de pagamento** com porcentagem por assinatura que possa mudar todo mês (comissão de parceiro).
- **Cupom recorrente:** desconto fixo por N cobranças (indicação de usuário).
- **Itens adicionais** na assinatura (site extra) e cobrança única com vários itens (revenda).
- Webhooks assinados e portal do cliente.

## Próximos passos de implementação

- Planos e recursos em `PlanTier` / `PLAN_DEFINITIONS`, checados no servidor (#28).
- Contador mensal de sessões por site para aplicar os limites e os avisos de 80%/100% (#63).
- Página de preços na landing e tela de upgrade no painel.
- Cobrança: provedor (#48), checkout (#49), webhook (#50), portal (#51).
- Parceiros e indicação: #110 a #116 e #83.
