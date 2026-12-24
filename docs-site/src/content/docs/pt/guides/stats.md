---
title: "Estatísticas e histórico de downloads"
description: "Veja o que você baixou no Maglev, o total de dados salvos, fontes e recordes, e escolha por quanto tempo o Maglev mantém o histórico local."
sidebar:
  order: 28
---

<div class="maglev-tldr">
  <strong>Resposta rápida:</strong> Stats soma o que você baixou neste celular: bytes, tempo, fontes, velocidades, anúncios bloqueados e recordes. Nada sai do celular.
</div>

<figure class="maglev-shot">
  <img src="/maglev/docs/screens/stats-01-overview.webp" alt="Stats em Week e Overview: 0 B baixado, o gráfico de cidade em pixels com o trem no dia de hoje, e os blocos Finished, Time spent, Top place e Blocked." width="540" height="1200" loading="lazy" />
</figure>

Stats é o registro dos seus downloads neste celular: quanto entrou, de onde, com que rapidez e o que o navegador bloqueou. Ele é lido de tabelas locais, e nada é enviado a lugar algum.

## O que Stats conta

O Maglev mantém uma linha para cada download concluído: tamanho, tempo gasto, bytes no Wi-Fi e nos dados móveis, tentativas, tipo, nome do arquivo, fonte, nome do site (só o host), formato e duração. As linhas são mantidas por um ano.

Ele também guarda totais diários (bytes, concluídos, falhos, tempo gasto e anúncios e rastreadores bloqueados como um número geral) e totais mensais, nos quais linhas com mais de um ano são incorporadas.

Nomes de arquivos ficam no celular. Endereços de páginas, títulos de páginas e palavras de busca nunca são guardados.

## Escolher um período

Escolha **Week**, **Month**, **Year** ou **All** no topo. Uma semana começa na segunda-feira. As setas andam um período para trás ou para frente, parando no seu primeiro dia registrado e em hoje. Para semana, mês ou ano, o número grande é o que você baixou naquele período, comparado com o período anterior.

## As seis seções

Seis chips ficam abaixo do período: **Overview**, **Cargo**, **Saved**, **Speed**, **Blocker** e **Records**.

- **Overview** é a cidade em pixels. Cada prédio é um dia (Week e Month), uma semana (Year) ou um mês (All); mais alto significa mais baixado. Arraste o trem pelo trilho, ou use as setas, para ler um. Os quatro blocos abaixo abrem suas seções: **Finished** (com falhos), **Time spent** baixando, **Top place** (sua fatia dos bytes concluídos) e **Blocked** (anúncios e rastreadores).
- **Cargo** mostra de onde vieram os downloads concluídos: **Torrents**, **Video sites**, **File links**, **Browser**, **Debrid**, **Shared to Maglev** ou **Unknown** para os mais antigos. Alterne entre **Size** e **Count**. **Top stations** classifica os sites do mesmo jeito; um torrent não tem site e fica de fora.
- **Saved** mostra o que os downloads eram: tempo de **Video** de sites de vídeo, **Songs** e álbuns, **Photos** e **Other files**. Ele também lista recordes como **Biggest** e **Longest wait**, sem mostrar nomes, e os **Quality and format** que você mais escolhe.
- **Speed** mostra sua velocidade máxima, a velocidade média por fonte e o Boost mode quando você o usou, dividido em bytes de **Wi-Fi** e **Mobile**. **Busiest day and hour** é um mapa de calor que você pode tocar ou arrastar, e um histograma agrupa downloads por velocidade em MB/s.
- **Blocker** conta o que o bloqueador de anúncios do navegador impediu: **Ads**, **Trackers** e avisos de cookies, no total e nunca por site. **Data not loaded** e **Time not waited** são estimativas, cerca de 24 KB e 0,3 segundos por requisição bloqueada, e **How the estimates work** explica a soma.
- **Records** guarda sua sequência, ingressos de marcos como seus primeiros 100 GB ou 1.000 downloads (os bloqueados mostram progresso), o cartão **Year in review** e o **Departure board** de números brutos do período.

## Manter as estatísticas ou esquecê-las

O menu ⋮ abre **Stats options**:

- **Keep stats** liga ou desliga a contagem. Desligado, nada novo é registrado; o que já está guardado permanece até você esquecer.
- **Share year card** aparece quando o cartão do ano é oferecido.
- **What Stats keeps** lista o que é guardado e por quanto tempo.
- **Forget history** remove cada download, dia e mês registrados depois que você confirma. Seus arquivos baixados ficam, e isso não pode ser desfeito.

Com as estatísticas desligadas, a tela mostra **Stats are off** e um botão **Turn on stats**.

## Year in review

De 1º de dezembro a 31 de janeiro, o Maglev oferece um cartão para o ano: **Share card** em **Records**, ou **Share year card** no menu ⋮. Escolha o que ele mostra em **Show on the card** e toque em **Share image**. A imagem é desenhada no celular e só sai quando você escolhe um app na folha de compartilhamento do Android. Ela guarda valores e no máximo o nome de um site, nunca títulos, nomes de arquivos, endereços de páginas ou palavras de busca.

## Stats em um backup

Em **Settings → Backup and restore**, ative **Include stats** antes de exportar. Na restauração, a prévia também tem um seletor **Stats**. As estatísticas incluem os nomes do que você baixou e os sites de onde veio, então deixe-as de fora se você não compartilharia esse arquivo.
