# Changelog e notas de versão do Maglev

_Notas de versão de cada versão do Maglev no Android, agrupadas em Stable, Beta e Early builds, com mudanças, correções e detalhes de download._

O que mudou em cada lançamento do Maglev, do mais recente para o mais antigo.

## Notas de versão

### Estável

1.7 1.6 1.5 1.4 1.3 1.2 1.1.3 1.1.2 1.1.1 1.1 1.0

### 1.7notas de versão

#### 1.7 · O que há de novo

- **Add to queue:** adicione links, torrents e vídeos agora, e inicie todos de uma vez depois em Transfers.
- **Pastas salvas:** guarde as pastas que você mais usa e escolha uma sempre que adicionar um download.
- **Partes:** escolha em quantas partes um download se divide, e veja se é o seu padrão ou só para este download.
- **Link copiado:** copie um link em qualquer lugar, abra Transfers e baixe-o com um toque.
- **Arquivos concluídos:** toque em um torrent concluído para abrir os arquivos dele; um arquivo com nome sem sentido é nomeado com o nome da página; você escolhe quantas linhas os nomes de torrents usam.
- **Botão Files:** no navegador, um botão Files que você pode mover ou ocultar mostra os vídeos e arquivos de uma página.
- **Stats:** veja quanto de dados móveis o Boost usou.
- **Limite de velocidade por download:** defina o limite de um download com o mesmo controle deslizante de Settings.

#### 1.7 · O que mudou

- **Mais rápido, mais suave, mais fácil de usar:** o Maglev ficou mais rápido para pesquisar, ordenar e carregar Stats, continua suave e usa menos bateria enquanto baixa, e funciona melhor com texto grande, TalkBack e teclado.
- **Stop Maglev:** a notificação de download tem um botão Stop Maglev, e os downloads que você parou continuam parados.
- **Vídeos que tocam:** o Maglev escolhe um formato de vídeo que seu celular consegue reproduzir e avisa quando um tamanho maior não vai tocar.
- **Mais sites funcionam:** alguns sites de vídeo que recusavam o Maglev agora baixam, entre eles o Bandcamp.
- **Mais fácil de ler:** chips selecionados, rótulos verdes e ícones ficaram mais claros em todos os temas.
- **Abas e ingressos:** reordene abas e mude ingressos sem arrastar.
- **Configurações mais curtas, e um guia:** Settings diz o mesmo com menos palavras e mais simples, e About → Help and guides abre o novo guia do usuário.
- **Rede:** a regra de baixar só em redes Wi-Fi com nome foi removida, porque versões mais novas do Android ocultam o nome da rede. Wi-Fi only continua funcionando.

#### 1.7 · O que foi corrigido

- **Downloads:** um download mantém o nome e o progresso quando sua conexão cai ou muda, e continua de onde parou mesmo em servidores que não dizem se o arquivo mudou, e um arquivo copiado para um cartão SD que não consegue guardá-lo fica seguro no celular em vez de ser cortado.
- **Links de debrid:** um link de download do TorBox continua funcionando depois que você reinicia o Maglev, e fica armazenado com segurança no celular.
- **Vídeos:** um vídeo adicionado de novo continua de onde parou e mostra o tamanho certo.
- **Navegador:** Go back sai de verdade de uma página que falhou, abas privadas bloqueiam mais anúncios, os cartões de download ficam acima do teclado e vídeos de aparelhos na sua rede doméstica baixam.
- **Instagram:** Try again with my account funciona, e links de story, destaque e compartilhamento abrem.
- **Celulares mais antigos:** atualizações, bloqueio de anúncios e sites de vídeo funcionam no Android 7, e o Android 10 salva na pasta certa.
- **Segurança:** links de feeds, páginas e torrents não podem alcançar os aparelhos da sua rede doméstica, e uma lista de bloqueio quebrada ou um vídeo não podem derrubar o app.
- **Também:** atualizações automáticas instalam uma vez quando um torrent para de compartilhar, pesquisar um torrent abre Add torrent, um link que já está em Transfers abre em vez de ser adicionado duas vezes, e limpar o histórico de Stats não conta downloads antigos em dobro.

*- @confusedjpeg encontrou e corrigiu o login do Instagram no navegador: Try again with my account agora realmente usa sua conta, e links de story, destaque e compartilhamento abrem (#880, #881).
- @shamilhabeebnelli garantiu que páginas web não possam fazer o Maglev alcançar aparelhos da sua rede doméstica, qualquer que seja a forma do endereço (#742).
- @ImperialXeno relatou o diálogo de download escondido atrás do teclado (#841), pediu que arquivos fossem nomeados com o nome da página de onde vieram (#888), e sugeriu abrir Add torrent pela Search e nomes de arquivos longos mais curtos (#839).
- @Sunnu126 pediu uma saída para o aviso de "already in Transfers", que agora tem um botão Open (#739).
- @Modder-Linux pediu Add to queue, para links esperarem e começarem juntos depois (#821).*

### 1.6notas de versão

#### 1.6 · O que há de novo
- **Mais sites:** YouTube Music, SoundCloud e muitos outros sites; sites de música abrem em Audio.
- **Links de compartilhamento:** baixe links do Google Drive, OneDrive e MediaFire.
- **Música:** músicas salvas como áudio ganham tags e capa, e letras quando podem ser encontradas.
- **Vídeos:** em sites de vídeo, legendas, capa e capítulos podem ir dentro do vídeo salvo.
- **Playlists:** uma playlist ou álbum de qualquer site de vídeo ganha uma pasta própria com arquivos numerados.
- **Torrents:** navegue pelos arquivos por pasta em Add torrent e na aba Files, e Stop when done para de compartilhar um torrent concluído.
- **Stats:** compartilhe seu ano como cartão pelo menu ⋮ em Stats.
- **Também:** grupos de abas no navegador, importação e exportação de favoritos, puxar para atualizar move o trem com o dedo, um botão Install para APKs, e um interruptor para desligar a vibração.

#### 1.6 · O que mudou
- **Transfers:** uma barra de mensagem substitui os banners empilhados; o menu tem Pause all, Select, Clear finished e Open downloads.
- **Página do torrent:** um bloco de ações com cada ação uma vez, e linhas de informações mais simples.
- **Notificações:** escolha One summary ou One per download em uma janela, com prévia de cada uma.
- **Settings:** Boost foi para Speed, e limites, partes e blocos de stream usam controles deslizantes.
- **Stats:** suas configurações de privacidade foram para o menu ⋮ em Stats.
- **Histórico:** uma seção por dia, recolhível, com datas completas.
- **Wi-Fi only:** desligado em instalações novas.
- **Também:** About está agrupado em Help, Community e Legal, o YouTube mostra título e canal de uma vez, cada botão Check now verifica só a própria lista, e o seeding com o app fechado acorda menos o celular.

#### 1.6 · O que foi corrigido
- Celulares mais antigos: o app 32-bit não fecha mais ao abrir no Android 7 a 10, e os botões inferiores no Android 8.1 ficam acima da barra de navegação.
- Armazenamento: o espaço livre é verificado de novo, então downloads que cabem não são mais recusados, e arquivos salvos em uma pasta de cartão SD abrem e podem ser compartilhados.
- YouTube: vídeos que mostravam "Couldn't read this video" baixam de novo, e um download de 1080p parado por uma reinicialização oferece Update para um link novo.
- Links: um link expirado oferece Start over sem perder a parte salva, sem rede agora diz "No internet connection", e Open na notificação de concluído funciona para uma pasta personalizada.
- Navegador: páginas abrem em celulares cujo navegador do sistema está ausente ou quebrado, Try again funciona depois de um erro, endereços de arquivos digitados baixam, e novas abas ficam à direita quando você desliza.
- Instagram, TikTok e VK: entrar pelo navegador conta, downloads do TikTok funcionam, e vídeos do VK são lidos ou dizem por que não podem ser.
- yt-dlp: uma atualização falha mostra o motivo, e Check now tenta de novo.
- Também: a aba Files troca suavemente, um toque duplo rápido em Start adiciona um download, uma adição duplicada não deixa mais um erro travado, mudar Connections per torrent pede reinicialização, e Auto-download lê links magnet em mais feeds.

*- @gietabhi10 corrigiu downloads de links diretos de arquivos no navegador: o Maglev não envia mais o endereço do próprio arquivo como a página de onde veio, o que alguns sites recusavam (#744).
- @shamilhabeebnelli deu ao Maglev uma regra única para um endereço na sua própria rede, para o leitor de links, o assistente e Stats tratarem formas como 127.1 do mesmo jeito (#743).
- @Avithegod2010 fez confirmações simples de "Added" se limparem sozinhas depois de cerca de 10 segundos, com um lote novo substituindo o anterior em vez de se empilharem (#666), e fez a verificação das abas do navegador dar o mesmo resultado em um checkout no Windows (#665).*

### 1.5notas de versão

#### 1.5 · O que há de novo
- **Boost mode:** downloads de links, vídeo e torrents usam Wi-Fi e dados móveis juntos, com um limite diário para os dados que usam.
- **Fotos e música:** salve imagens do Instagram, X, Bluesky, Pinterest, Tumblr e Flickr, e músicas, álbuns e playlists do JioSaavn como áudio.
- **Adição mais rápida:** compartilhe um link e ele começa a baixar na hora, cole muitos links e revise-os antes de adicionar, e o Maglev agora aparece em Open with para links da web.
- **Downloads melhores no navegador:** vídeos tocam com o bloqueio de anúncios ativado, os players de sites de anime são encontrados, um .torrent tocado abre Add torrent, arquivos sem extensão ganham uma, e streams de vídeo salvam como MP4.
- **Torrents:** as conexões de peers podem ser criptografadas, torrents de resultados de busca não esperam mais para sempre, e um torrent pode continuar a partir de arquivos já na pasta, até de arquivos baixados por outro app.
- **Stats:** uma tela de Stats refeita, dividida em seções em vez de uma rolagem longa.
- **Notificações mais calmas:** um resumo para todos seus downloads e um aviso quando terminam, ou escolha uma notificação para cada download.
- **Também:** Stop Maglev em Settings e Transfers, bloqueio de redirecionamentos automáticos de um site, mensagens mais claras para sites ausentes e Snapchat, e navegadores Firefox agora listam o Maglev para qualquer tipo de arquivo.

#### 1.5 · O que foi corrigido
- Torrents: um torrent pausado porque não há VPN mantém as partes que já baixou, você pode remover todos os arquivos baixados de um torrent e mantê-lo para escolher mais depois, e os avisos na página do torrent ficam na tela onde quer que você role.
- Downloads: a pasta padrão Download/Maglev não usa mais o armazenamento do app quando outra versão do Maglev deixou um arquivo nela; se a pasta escolhida sumiu, o download mostra um erro com um caminho para as configurações de Storage e o arquivo é mantido; remover um vídeo também remove suas legendas salvas; cancelar um download pausado o limpa da notificação resumida.
- Fotos: publicações com fotos não são mais chamadas de "video" em nomes de arquivos, erros e mensagens de login.
- Navegador: os players de sites de anime são encontrados de novo em navegadores de sistema mais antigos, Dark pages segue o visual do Maglev, páginas de texto simples e JSON continuam legíveis, e Site settings fica aberto enquanto você muda interruptores.
- Transfers: o cartão "Added N of N" se limpa sozinho, o tempo restante não é cortado, e o TalkBack volta para o botão More depois que o menu fecha.
- Search e Feeds: Reset também restaura a ordem, magnets não contam mais endereços de rede como peers, e os chips de Feeds não são cortados ao meio.
- Settings: descrições longas quebram de linha por completo, o limite do Boost salva quando o teclado fecha, a busca de configurações encontra Boost mode, e Updates mostra quando as fontes foram verificadas por último.
- Também: Stats conta álbuns, faixas e músicas corretamente com um estilo de relógio, salvamentos só de áudio tiram a altura de vídeo dos nomes, avisos de backup mais claros, botões Free up space compactos, e uma lista completa de licenças de código aberto.

*- @jawz26 adicionou Always allow para redirecionamentos bloqueados, para um site continuar levando você aos lugares escolhidos enquanto os outros redirecionamentos ficam bloqueados (#584).
- @Avithegod2010 fez o TalkBack voltar ao botão ⋮ More depois que a janela fecha em Transfers (#661).*

### 1.4notas de versão

#### 1.4 · O que há de novo
- Um novo bloqueador de anúncios no navegador do Maglev, baseado no motor de bloqueio do Brave (adblock-rust). Ele usa oito listas completas: EasyList, EasyPrivacy, as listas próprias do uBlock Origin incluindo suas correções rápidas, e a lista de rastreadores e telemetria do HaGeZi. Settings → Browser → Filter lists mostra as listas e quando cada uma foi atualizada.
- Settings → Browser → Filter lists agora oferece todas as listas que o uBlock Origin oferece, em grupos: anúncios, privacidade, malware, incômodos, vários propósitos e regiões. Uma lista que você ativa é baixada para o celular na hora, e a lista de listas se renova diariamente. Algumas listas úteis já vêm ativadas (sites maliciosos, a lista do Peter Lowe, anúncios móveis do AdGuard, avisos de cookies, sobreposições de pop-up, banners de "abrir no app" e rastreamento de links), e as listas do seu idioma ou país são ativadas sozinhas, uma vez para cada idioma ou país. Uma que ainda não pode ser baixada espera e é tentada de novo; Update now também tenta.
- O bloqueador também oculta as caixas vazias que os anúncios deixam e roda as pequenas correções de página do uBlock Origin, que desfazem muitos avisos de "desative seu bloqueador de anúncios". Desligue para um site pelo menu ⋮ do navegador.
- O bloqueador agora pega mais coisas: endereços de rastreamento e telemetria que bloqueadores de DNS cobrem, frames e beacons bloqueados, e conexões no estilo de chat que páginas abrem fora das requisições normais.
- Uma página que é ela mesma um anúncio ou rastreador é bloqueada, com uma página curta que diz isso.
- Serviços de debrid: baixe torrents pela sua própria conta TorBox. O TorBox busca o torrent, e o Maglev salva os arquivos no celular. Ative em Settings → Debrid services e escolha Direct ou Debrid ao adicionar um torrent. Uma nuvem em uma transferência significa que ela veio pelo TorBox.
- Se o TorBox já tem um torrent, Add torrent diz "Ready on TorBox" e você pode escolher quais arquivos salvar. Se não tem, você pode pedir ao TorBox para buscá-lo ou baixá-lo diretamente.
- AllDebrid, Real-Debrid e Offcloud também funcionam como serviços de debrid.
- Todos os serviços de debrid são experimentais e precisam de um plano pago no serviço. Contas TorBox Free não podem ser usadas por apps, então o Maglev não oferece TorBox para elas e baixa diretamente em vez disso. Sua conta continua conectada, e um plano pago do TorBox permite que o Maglev a use. Conte como foi no GitHub.
- As playlists mostram uma imagem ao lado de cada vídeo em Choose videos.
- Adicione seu próprio mecanismo de busca para o navegador do Maglev, como SearXNG ou Kagi, em Settings → Browser → General.
- Settings → Tips tem 18 dicas novas, para links de vídeo, formatos de som, playlists, filtros de arquivos, login e mais.
- O navegador do Maglev agora oculta sobreposições de pop-up e banners de "abrir no app", remove rastreamento de links e pede aos sites para não vender nem compartilhar seus dados.
- Toque na barra de endereços do navegador para abrir um link copiado com um toque, ou para pesquisar um texto copiado.
- Streams de vídeo que antes salvavam como .ts agora salvam como arquivos MP4 que tocam e podem ser compartilhados em qualquer lugar. Nada é recodificado, então a qualidade continua a mesma. Um stream que não pode ir para um MP4 ainda salva como .ts, como antes.

#### 1.4 · O que mudou
- O Maglev agora tem uma aba Browser. Se você já usa o Maglev, ela aparece entre Feeds e Settings; instalações novas recebem Browser no lugar de Feeds. Ative ou desative abas em Settings → Appearance → Tabs.
- Add torrent mostra um cartão de seleção que diz se os arquivos cabem, em vez de uma barra de espaço separada.
- A linha de Settings para Video sites mostra o formato de som quando downloads salvam como áudio.
- As janelas mostram uma barra de rolagem só quando há mais para rolar.
- Downloads de vídeo, navegador e playlist agora usam várias partes ao mesmo tempo, como outros downloads de link, e o padrão são 8 partes (até 32), para terminarem mais rápido. Settings → Adding and finishing → Video stream chunks at once define quantos blocos de um vídeo são buscados juntos (3, 6, 9 ou 12). Mais podem ser mais rápidos em uma conexão rápida e usam mais memória.
- O Maglev não troca mais a pasta de um torrent nem o inicia de novo sem perguntar. Se arquivos foram deixados por uma instalação anterior, ou apagados enquanto o Maglev estava fechado, o torrent espera como "Needs your choice". Escolha uma pasta, Use same folder (só quando arquivos foram apagados) ou Cancel. O Maglev também percebe arquivos apagados em até um minuto enquanto está aberto.
- Os torrents alcançam mais peers. uTP e IPv6 estão ativados, endereços mortos são descartados mais rápido, e cada torrent pode manter 60 conexões por padrão. O cartão diz "Connecting to peers · 0 of N reachable", ou "Connected to N peers, waiting for data".

#### 1.4 · O que foi corrigido
- Vídeos em sites de notícias que carregam um player com anúncio, como o BBC News, tocam com o bloqueio de anúncios ativado em vez de girar para sempre.
- Parâmetros de rastreamento como utm_source e fbclid são removidos de um endereço que você digita ou abre de outro app, não só de links que você toca, e a barra de endereços e o histórico mostram o endereço limpo.
- Um site digitado sem https:// cujo endereço seguro tem um certificado para outro nome abre por http em vez de mostrar "Couldn't open this page securely". Um endereço digitado com https:// ainda recusa um certificado ruim.
- Avisos de cookies, pop-ups de login do Google e banners de "abrir no app" incomodam menos: a lista de avisos de cookies do AdGuard e uma nova lista de correções do Maglev vêm ativadas por padrão (Settings → Browser → Filter lists).
- Enquanto você digita em Filter files em Add torrent, Start download fica acima do teclado.
- Skip em arquivos concluídos agora avisa que arquivos concluídos não podem ser pulados, e pula o resto.
- Quando uma atualização não passa nas verificações do Maglev, Settings → Updates diz por quê.
- Fazer um MP3 não parece mais travado em 90% enquanto o arquivo está pronto.
- Alguns links de arquivo que vão para outro servidor falhavam ao baixar; agora funcionam.
- Uma publicação compartilhada do Instagram sem vídeo oferece abri-la no navegador do Maglev.
- A lista de rastreamento de links agora se ativa sozinha: o primeiro download dela estava sendo recusado.
- "Couldn't open this page securely" aparece só quando a página que você abriu tem um certificado ruim, não quando algo dentro de uma página tem, e aparece na hora.
- Um frame de anúncio oculto volta se a página depois o aponta para algo permitido.
- Update now não contata mais o catálogo de listas quando Wi-Fi only ou VPN only proíbe.
- Depois de Stop adding em uma playlist, Try again aparece para cada vídeo que não foi adicionado.

### 1.3notas de versão

#### 1.3 · O que há de novo
- Compartilhe um link de vídeo com o Maglev e um cartão abre na hora, sobre o app em que você estava. Toque em Download e ele baixa em segundo plano na qualidade de sempre, ou toque em More options para escolher.
- More options abre Download options: escolha Video ou Audio, a qualidade, o idioma do som e a qualidade do som, o nome do arquivo e onde salvar. Você também pode salvar as legendas do site, cada idioma como um arquivo próprio ao lado do vídeo.
- Vídeos com som dublado: escolha qualquer idioma de som que o vídeo tenha. Settings → Video sites → Sound language começa cada vídeo no idioma original ou no idioma do seu celular, e o cartão diz qual som você vai receber.
- Playlists: um link de playlist abre Choose videos, onde você marca os vídeos que quer. O Maglev os adiciona um por vez em segundo plano, e você pode tocar em Stop adding a qualquer momento. Uma notificação e uma linha em Transfers dizem como cada vídeo foi. Um vídeo compartilhado de uma playlist oferece Open full playlist.
- Downloads de áudio listam cada arquivo de som que o site tem, por bitrate e com seu tamanho, como "160 kbps · Best · 4.1 MB". Escolha o formato: Best quality (o padrão) pega o melhor som e salva Opus como um arquivo .opus com tags, AAC como .m4a, e MP3, FLAC ou WAV como estão. Original mantém o arquivo do site sem mudanças. Opus, M4A e MP3 salvam nesse formato. MP3 pode ser Variable ou de 96 a 320 kbps, com título, artista e capa. O download mostra "Making MP3" com uma porcentagem.
- Audio only agora funciona em sites que dão um arquivo com imagem e som juntos, como X, Instagram e TikTok. O Maglev mantém o som como um arquivo .m4a, ou faz um MP3 se você escolher isso.
- Em sites que separam imagem e som, como o YouTube, você pode escolher qualquer arquivo de som que o site oferece. No YouTube o padrão agora é o som Opus dele (até cerca de 160 kbps) em vez de AAC a 128 kbps.
- 1440p e 2160p, quando o site tem.
- O Maglev pode procurar um vídeo em quase qualquer site, não só nos que conhece. Enquanto procura você vê "Looking for a video on this page…" com Cancel, e para depois de cerca de 20 segundos. Uma página sem vídeo oferece abri-la no navegador do Maglev.
- Filter files: Add torrent e a aba Files de um torrent têm uma caixa Filter files quando o torrent tem mais de um arquivo. All e None agem nos arquivos que correspondem, e "No files match" aparece quando nada corresponde. Na aba Files, Select these marca cada correspondência, para First, Normal, Skip ou Remove agirem em todas de uma vez.
- Sete sites a mais que o Maglev conhece: Facebook, clipes do Twitch, Streamable, Tumblr, LinkedIn, Rumble e Bilibili.
- Sites que só transmitem, como o SoundCloud, também podem ser baixados. O som deles salva como .m4a, ou como MP3 se você escolher isso.
- Settings → Video sites define o que um link de vídeo salva por padrão em Save as: Video ou Audio, a qualidade de vídeo (até 2160p, ou Ask each time) e o idioma do som. Audio quality (Best, até 160, 128, 96 ou 64 kbps, ou Smallest), Audio format e MP3 bitrate são os padrões para o cartão rápido, Download options e playlists, e você ainda pode mudá-los para cada vídeo em Download options.
- Vídeos que precisam da sua conta agora avisam, e você pode entrar no site pelo navegador do Maglev e tentar de novo. Settings → Video sites → Sites that use your account lista os sites em que o Maglev usa sua conta, deixa você adicionar um site e permite parar a qualquer momento, com ou sem sair da conta.
- Para um site que não deixa você entrar pelo navegador do Maglev, você pode importar um arquivo cookies.txt de um computador. O Maglev o mantém criptografado no celular.
- Change link: um arquivo pausado ou baixando pode receber um link novo. Abra o download e toque em Change ao lado de Link, depois cole um link ou use Find it on the page. Se o link novo for o mesmo arquivo, o download mantém o progresso. Se não for, você escolhe Keep the old link ou Start over with this link.
- Um download lento ou travado por 30 segundos oferece "Slow? Try another link.", que abre a mesma janela de Change link.
- Sort by type: Settings → Storage → Sort by type coloca downloads novos em uma pasta do tipo deles, como Videos ou Music. Arquivos que você já tem ficam onde estão, e uma pasta escolhida para um download é usada como está. Começa ativado em instalações novas. Se você está atualizando, seus downloads continuam indo para onde vão agora até você ativá-lo.
- Settings → Browser → Privacy and site data → Keep pop-up and ad choices from private tabs: quando desativado, as escolhas de pop-up e anúncios que você faz para um site em uma aba privada voltam ao que eram quando você sai da navegação privada. Fica cinza enquanto Private browsing está desligado.

#### 1.3 · O que mudou
- Resultados de busca com poucos seeders dizem isso claramente: "0 seeders" ou "Low seeders: 1", e a prévia explica que um torrent baixa dos seus seeders, as pessoas que o compartilham.
- Tamanhos de vídeo que o site dá exatamente aparecem claramente, como "1080p · 82 MB". Tamanhos que o Maglev só pode estimar são marcados com "~", como "~82 MB".
- As barras de progresso continuam se movendo enquanto o Maglev lê uma página, verifica um link ou termina um download, para não parecerem travadas. "Making MP3" mostra sua porcentagem real.
- Quando o link de um download de vídeo expira, o Maglev lê a página de novo e continua com a mesma qualidade e nome. Isso agora também funciona para vídeos de qualquer site e para downloads transmitidos, não só para os sites que o Maglev conhece.
- A qualidade de vídeo mudou de Settings → Browser para Settings → Video sites, e agora é o padrão para links de vídeo também.
- O menu ⋮ de um download segue o de um torrent: Folder, Share, Copy link e Delete no topo, depois Change link…, Speed limit e Find subtitles.
- Arquivos e streams salvos pelo navegador do Maglev são nomeados com o título da página, em vez de nomes como "master.m3u8" ou uma sequência de letras aleatórias.
- About: os links de Support Maglev foram atualizados.
- Os logins do navegador do Maglev não entram mais nos backups de apps do Android. Backups feitos antes da 1.3 ainda podem contê-los, então se você está conectado a sites no navegador do Maglev, apague o backup antigo das configurações de backup da sua conta Google.

#### 1.3 · O que foi corrigido
- Abrir um arquivo .torrent na tela Transfers, e abrir um .torrent com o Maglev a partir de outro app, vão direto para Add torrent em vez de dizer que o arquivo não é um link.
- Copiar um download concluído para uma pasta que você escolheu não deixa mais um arquivo pela metade, nem uma segunda cópia com "(1)" no nome, quando o Android fecha o Maglev durante a cópia.
- Wi-Fi only, VPN only e suas outras regras de download valem para todos os downloads de uma vez, mesmo enquanto os arquivos de um torrent estão sendo movidos.

*- @confusedjpeg adicionou o filtro de arquivos em Add torrent, para escolher mais rápido em um torrent com muitos arquivos (#458).*

### 1.2notas de versão

#### 1.2 · O que mudou
- Atualizações de app mais seguras. Cada lançamento agora traz informações de atualização assinadas, e o Maglev só oferece uma atualização quando a assinatura confere. O arquivo que ele baixa precisa corresponder exatamente antes de instalar.
- Se a API do GitHub estiver com limite de taxa, o Maglev verifica o github.com em vez disso, para você ainda saber das atualizações.
- Um lançamento que deixamos de oferecer por estar quebrado nunca é oferecido de novo, mesmo se o Maglev já o tiver encontrado ou baixado. Uma cópia baixada é apagada, e um download antigo nunca é instalado.
- Se o Android do seu celular for antigo demais para a versão mais nova, o Maglev avisa e oferece a versão mais nova que roda nele, em vez de nada.
- Antes de baixar uma atualização, o Maglev verifica se há espaço livre suficiente para ela.
- Um download de atualização que para no meio, por exemplo quando o Wi-Fi cai, continua de onde parou, e só começa de novo se o arquivo no GitHub mudou.
- Mensagens de atualização mais claras: por que uma atualização não pode ser instalada neste celular, quando o Android a bloqueou, e quando as informações de atualização não puderam ser verificadas.
- Se as informações de atualização não puderem ser verificadas, Settings → Updates tem "Check GitHub without the update signature". O Maglev ainda verifica o arquivo antes de instalar, e você confirma a instalação.
- Legendas: a janela para um único vídeo é mais simples. O lápis abre um modo de edição com busca própria, e a lista e a barra de Download saem do caminho enquanto você digita. O ano digitado, como "(2026)", fica no nome.
- Legendas: cada lançamento é uma linha que lista cada fonte que o tem. Se um download de uma fonte falha, o Maglev tenta a próxima.
- Legendas: uma linha cujo nome de lançamento corresponde ao seu vídeo recebe a marca "Probably fits".
- Legendas: enquanto a busca roda você vê uma linha de status e linhas provisórias, e uma busca vazia diz "No results" em vez de deixar uma barra de Download que não faz nada.
- About: uma linha "Support Maglev" lista as formas de apoiar o app. As linhas do site e do log de depuração estão mais arrumadas.

#### 1.2 · O que foi corrigido
- Vídeos do YouTube com áudio dublado agora mantêm a faixa de áudio original, para vídeo e para Audio only, em vez de às vezes escolherem uma dublagem.
- Legendas: linhas de outro idioma não aparecem mais por causa de uma tag de idioma no fim do nome, e os arquivos originais em inglês do Subtitle Cat são encontrados.
- Legendas: Back fecha a lista "Other" primeiro, antes de fechar a janela.

### 1.1.3notas de versão

#### 1.1.3 · O que há de novo
- Legendas: a janela tem um campo de nome, para você mudar o que o Maglev pesquisa. Enquanto a busca roda, uma barra de Download cinza mostra quantas fontes foram consultadas ("Asked n of N sources") e depois diz "Pick a subtitle".

#### 1.1.3 · O que mudou
- A busca de legendas é mais rápida. A resposta de uma fonte prendia o app inteiro, e agora cada fonte responde em cerca de 1,5 segundos.

#### 1.1.3 · O que foi corrigido
- Pause all agora segura downloads que uma regra de VPN ou um agendamento pausou, e um torrent concluído esperando para semear continua pausado em vez de começar de novo.
- Uma verificação em segundo plano não desfaz mais um Pause que você acabou de tocar.
- Tocar em Pause e Resume rápido termina no último toque que você fez.
- Alguns sites amarram o link de um stream à identidade do seu navegador (seu User-Agent) e recusavam o download. O Maglev agora busca o stream com o mesmo User-Agent que a página usou, então eles baixam.
- Janela de legendas: Download fica acima do teclado enquanto você renomeia, e o lápis não pula mais quando o campo de nome abre.

*- @confusedjpeg corrigiu Pause all para segurar torrents pausados por uma regra de VPN ou agendamento (#290), impediu uma verificação em segundo plano de desfazer um Pause (#291), e fez a CI rodar os modelos primeiro (#292).*

### 1.1.2notas de versão

#### 1.1.2 · O que há de novo
- Search → Sort and filter tem Custom size: digite qualquer tamanho mínimo e máximo em KB, MB, GB ou TB, como 1.5 GB a 4 GB ou acima de 700 MB. Um chip acima dos resultados mostra o intervalo, e tocar no × o remove. O controle deslizante continua funcionando como antes.
- Settings → Watches tem "Download from risky sources", desativado por padrão. Quando uma cópia nova de um título acompanhado está só em uma fonte arriscada, como o The Pirate Bay, a notificação avisa e oferece Open em vez de Download. Ative o interruptor para ter Download de volta, com o mesmo aviso que o Search mostra na tela Add.
- O Maglev verifica atualizações do app uma vez por dia mesmo fechado. No modo Tell me você recebe um aviso; nos modos de download a atualização baixa só no Wi-Fi e espera você tocar em Install. Ele nunca instala sozinho.
- Legendas: enquanto a busca automática ainda roda, a linha de uma transferência oferece Pick now. Os resultados aparecem conforme cada fonte responde, e você pode escolher um na hora em vez de esperar até dois minutos por todas as fontes.

#### 1.1.2 · O que mudou
- O Maglev agora atualiza o próprio suporte a vídeos (yt-dlp): verifica o checksum do arquivo, testa a versão nova antes de usá-la, e volta para a anterior se a nova não rodar. Atualizações automáticas usam só Wi-Fi; Update now e Check now podem usar dados móveis porque você pediu.
- A lista de bloqueio de anúncios e outras listas são atualizadas uma vez por dia enquanto o Maglev está fechado, no Wi-Fi. Se a lista de bloqueio de anúncios não puder ser baixada do GitHub, o Maglev tenta mais uma vez pelo jsDelivr, uma cópia pública do mesmo arquivo.
- Uma cópia do Maglev compilada por outra pessoa (um fork, uma versão de teste ou uma versão do F-Droid instalada à mão) não pode se atualizar, e agora avisa isso na página Updates com um link para o GitHub, em vez de baixar a atualização todo dia e falhar.

#### 1.1.2 · O que foi corrigido
- Downloads enviados ao Maglev pelo Soul Browser abrem o cartão de compartilhamento de novo, pronto para baixar. Desde a 1.1 o cartão fechava antes que você pudesse vê-lo, e antes isso dizia "No link in what you shared".
- Um vídeo tocando em um player incorporado de outro site, comum em sites de anime e streaming, agora baixa pelo navegador do Maglev com o referrer e os cookies que o player usou. Alguns desses sites recusavam o download antes com "The site refused this link". Streams cujas partes estão disfarçadas de imagens são salvos sem o disfarce, então tocam.
- Quando a leitura de um vídeo falha porque o Maglev ainda roda o suporte a vídeos com que veio, ele avisa e oferece Update now, em vez de só "Couldn't read this video".
- O horário da última atualização das listas não mostra mais "57 y ago" depois de restaurar um backup.
- Resultados de legendas que chegam enquanto você escolhe uma são mantidos, para a lista não parar mais em "searching" para sempre.

### 1.1.1notas de versão

#### 1.1.1 · O que há de novo
- A Search tem uma nova ordem Best match, agora o padrão. Resultados que contêm todas as palavras digitadas vêm primeiro, depois os mais compartilhados. Mude na janela de ordem.
- Settings → Search sources tem "Include adult results in All", mostrado enquanto Show adult sources está ativado. Fica desativado por padrão, então fontes e resultados adultos aparecem só no chip Adult.

#### 1.1.1 · O que mudou
- Torrents-CSV agora vem desativado por padrão porque retornava resultados sem relação. Ative de novo em Settings → Search sources.
- Se sua ordem de busca era "Most shared", ela passa para Best match uma vez. Escolha "Most shared" de novo e ela fica.
- Quando algo não cabe, o Maglev diz quanto liberar: "Free up 3 MB to download this." Ele acrescenta "Your other downloads are using the rest." quando downloads inacabados ocupam parte do espaço. Antes, o cartão de compartilhamento podia dizer "Needs 123 MB, 242 MB free" e ainda recusar.
- Toda tela agora avalia o espaço do mesmo jeito. Add torrent, Add a link, a busca e o assistente mantêm o mesmo espaço livre para o celular que o cartão de compartilhamento, então um download que eles deixaram entrar não pausa mais na hora como Storage full.
- Em 144p e 240p, downloads do YouTube usam a faixa de som pequena, então o arquivo fica bem menor. 360p ou mais mantêm a faixa normal, e vídeos de duas faixas preferem som estéreo ao 5.1.

#### 1.1.1 · O que foi corrigido
- Resultados adultos não aparecem mais em uma busca normal como "dune" quando Show adult sources está desativado, mesmo quando uma fonte não os marcou como adultos. Filmes rotulados como movies ou TV, como "xXx (2002)", nunca são ocultados.
- Um download concluído cujo arquivo você apagou em um gerenciador de arquivos não mostra mais Open. A página dele diz "File deleted outside Maglev", e a linha da lista diz o mesmo depois que o Maglev verifica seus arquivos pela próxima vez. Ela oferece Download again, que começa do início com o mesmo nome, e Remove from list. Se você restaurar o arquivo, a linha diz Done de novo.
- Um torrent cujos arquivos estão ausentes não mostra mais Open, Share e Open folder na página dele. As escolhas do banner continuam.
- Vídeos que vêm como arquivos separados de imagem e som terminam de se unir muito mais rápido, e a etapa Finishing não termina mais com "Done in 1 s".
- Compartilhar um link cujo servidor está ocupado ou não responde não diz mais "This is a web page, not a file". O cartão diz que o servidor está ocupado, ou "Couldn't check this link", e oferece Try again.
- Um magnet adicionado sem a tela Add não lê mais "0 found" antes de qualquer coisa ser contada, e "Trackers replied 0 of N" não aparece mais quando o Maglev não tem como saber. Contagens de peers e seeders mostram só números que o Maglev mediu.
- Quando um site de vídeo pede ao Maglev para esperar antes de tentar de novo, o Maglev espera o tempo que o site pediu.
- Um download que levou menos de um segundo mostra "under 1 s" em vez de um tempo inventado.
- As dicas nomeiam as telas e botões reais, e a tela About não lista mais páginas web como um tipo de download. Os links das fontes de legendas apontam para os sites atuais delas.

### 1.1notas de versão

#### 1.1 · O que há de novo
- Nomes longos de transferências podem ser lidos por completo. A página de uma transferência mostra o nome inteiro abaixo dos botões do topo: até 3 linhas, depois Show more. Selecione uma transferência e o nome completo aparece acima de Pause, Resume e Delete.
- Settings → Appearance → Transfer name lines: escolha 1, 2 ou 3 linhas em cada cartão em Transfers, ou Full name.
- Compartilhe um link para um arquivo que o Maglev não reconhece pelo nome, como um arquivo .bin ou .csv, e o Maglev pergunta ao servidor primeiro. Se for um arquivo, você recebe o download com seu nome e tamanho em vez do cartão de página web.

#### 1.1 · O que mudou
- O Maglev agora pode oferecer versões de correção como 1.1.1 no atualizador, não só versões novas como 1.2.
- "Done in" em um download de vídeo concluído agora inclui o tempo gasto unindo vídeo e som.

#### 1.1 · O que foi corrigido
- Abrir o Maglev pelo ícone não traz mais de volta a tela Add de um link que você compartilhou antes e já adicionou ou fechou.
- O cartão What's New não abre mais sobre um link que você acabou de compartilhar.
- A tela inicial mostra o trem do Maglev no Android 12 ou posterior em vez de uma tela em branco.
- "This waits for Wi-Fi." em Add a link e Add torrent agora aparece e desaparece conforme o Wi-Fi cai e volta com a tela aberta.
- Escolher Custom para um limite de velocidade abre o campo com o teclado levantado.
- Em tamanhos de texto grandes, rótulos de menu, contagens de filtros e estatísticas de torrents não são mais cortados.

### 1.0notas de versão

#### 1.0 · O que há de novo
- Maglev 1.0: o primeiro lançamento estável.
- O Maglev agora baixa quase qualquer link. Compartilhe ou cole um link do YouTube, X, Instagram ou outro vídeo, escolha uma qualidade, e o Maglev salva o vídeo. Links de vídeo são experimentais: alguns sites podem falhar. Se um falhar, conte para nós com Report a bug em Settings › About. Arquivos, links magnet e torrents funcionam como antes.
- No navegador, pressione e segure um vídeo no YouTube, X ou Instagram e escolha Download this video.
- O Maglev mantém o suporte a sites de vídeo atualizado sozinho, uma vez por dia no Wi-Fi. Veja Settings → Updates → Video sites.
- Tips, em Settings → Tips: 47 dicas curtas por tema. Deslize entre elas ou escolha um tema.
- Deslize a barra de endereços do navegador para a esquerda ou direita para trocar de aba.
- Tocar no endereço abre um editor em tela cheia com esta página, seus favoritos e páginas recentes. Back sai dele.
- Site settings, pelo cadeado na barra de endereços ou pelo menu da página: anúncios, pop-ups e limpeza dos dados deste site em um só lugar.
- Pop-ups: um cartão pergunta antes de um site abrir um. Block lembra o site, e cada site pode ser definido como Ask, Allow ou Block. Blocked pop-ups lista o que foi impedido.
- Bloqueie cookies de outros sites em Settings → Browser → Privacy and site data, e tente https primeiro em Settings → Browser → Advanced.

#### 1.0 · O que mudou
- O menu da página é mais curto: Back, Bookmark, Reload, Share e Forward no topo, depois Find in page, Desktop site, Site settings, Bookmarks, History e Browser settings. Text size fica em Settings → Browser → General.
- As configurações do navegador estão agrupadas em Browsing, Privacy and safety, Downloads, Your pages e More.
- Puxar para recarregar segue o dedo suavemente e usa as cores do Maglev.
- Os ícones das abas Transfers e Search têm animações novas.

#### 1.0 · O que foi corrigido
- O Maglev agora aparece na lista de gerenciadores de download do Firefox.
- Links compartilhados de mais navegadores são encontrados, e quando um não pode ser lido, o Maglev oferece copiar os detalhes para um relato de bug.
- Um link compartilhado abre a página em vez de ser pesquisado.
- Find videos on this page abre a página primeiro, e o texto selecionado em páginas escuras é legível.
- Downloads de servidores que enviam o arquivo inteiro em uma resposta parcial agora terminam.
- Um download de link ou vídeo sem nome não mostra mais "Torrent" na notificação.

### Beta

0.33 0.32 0.31 0.30 0.27 0.26 0.25 0.24 0.23 0.22 0.21 0.20

### 0.33notas de versão

#### 0.33 · O que foi corrigido
- Os resultados de busca não desaparecem mais depois de uma busca em que algumas fontes não responderam. A linha de fontes abaixo da contagem de resultados fica com uma linha de altura, e os resultados aparecem abaixo dela.

### 0.32notas de versão

#### 0.32 · O que há de novo
- Favoritos no navegador. Escolha Add bookmark no menu da página, e um ícone de favorito na barra de endereços mostra que a página está salva. Os favoritos ficam na página inicial de uma nova aba, no topo das sugestões da barra de endereços, e em Bookmarks (menu da página ou Settings → Browser), onde você pode pesquisar, renomear, remover e mover um para o topo. Os backups os incluem, e restaurar os adiciona aos que já estão no celular.
- Uma nova aba abre em uma página inicial com seus favoritos, os sites que você mais visita e páginas recentes.
- Pressione e segure um vídeo em uma página para baixá-lo ou ao seu stream.
- Puxe para baixo em uma página para recarregá-la.
- Clear this site's data, no menu da página, tira você de um site e deixa os outros em paz.
- Navegação privada, em Settings → Browser. O Maglev não guarda histórico e não reabre suas abas. Quando você sai do navegador, ele limpa os cookies e páginas em cache dos sites que visitou. Armazenamento de sites e cookies de terceiros podem ficar.
- Dark pages, em Settings → Browser, escurece sites que só têm visual claro enquanto o celular está no modo escuro.
- Selecione um link em qualquer app e escolha Download with Maglev no menu de texto. Você pode encontrá-lo em ⋮.
- Tocar em um link web copiado abre a mesma janela de download em um toque que compartilhá-lo.
- Quando Transfers está vazio, ele mostra como enviar um link de outro app com Share.
- Export debug log, em Settings → About, salva um log que você pode anexar a um relato de bug. Links, cookies, senhas e chaves de tracker são removidos antes.

#### 0.32 · O que mudou
- Change folder nas telas de adicionar agora muda a pasta só para aquele download. Sua pasta padrão continua a mesma.
- Opções de rede de torrents como a porta, DHT e a lista de bloqueio ficam em Settings → Network → Advanced. As mudanças valem assim que você reinicia o downloader pelo banner.
- A linha da lista de bloqueio diz se a lista está ativada, desativada ou não pode ser lida.
- Downloads do navegador enviam os cookies da página, Referer e Origin em cada redirecionamento e requisição de stream, para mais sites aceitarem.
- Velocidades mostram 3 dígitos, para os números de um cartão ficarem no lugar.
- Na Search, a contagem de resultados vem primeiro, com uma linha curta sobre as fontes abaixo.
- Abrir o app é mais rápido, e a tela não pisca mais em cinza primeiro.
- O app está menor.

#### 0.32 · O que foi corrigido
- Abrir a mesma página duas vezes pelo History agora abre de novo.
- Um site que recusa um link agora diz "The site refused this link" em vez de pedir login.
- Downloads de link continuam depois que você alterna entre Wi-Fi e dados móveis.
- Quando um servidor limita quantas partes aceita, o download mantém o progresso e continua com menos partes.
- Um download de link sem rede diz No internet connection em vez de Waiting for the server.
- Falta de espaço nas telas de adicionar mostra quanto você precisa e quanto está reservado para outros downloads.
- Feeds: Skip episodes I already have não pula mais o mesmo número de episódio de outra série. Uma série identificada só por um ano, como 1923, mantém o nome.
- Uma página web compartilhada abre na aba Browser em vez de abrir uma segunda cópia das abas do app.
- Se reiniciar o downloader falha depois de uma mudança de rede, o Maglev tenta de novo.
- Ações de deslizar nas linhas de Transfers não aparecem mais nas bordas enquanto você não está deslizando.

### 0.31notas de versão

#### 0.31 · O que há de novo
- Legendas para uma temporada inteira. See all lista uma linha por episódio, como S02E01 · Title, com seu tamanho e o que aconteceu. Toque em um episódio para escolher a legenda dele. Quando os episódios têm um melhor resultado claro, Use the best match for 23 salva todos com um toque. Uma correspondência só é salva quando título, temporada, episódio e idioma concordam; o resto fica para você escolher.
- Quando uma busca de legendas ou de torrents não encontra nada, ela mostra as fontes que você não ativou, com um botão para ativá-las.

#### 0.31 · O que mudou
- Um torrent concluído cujos arquivos mudaram no disco diz Done · Files changed em vez de parar em 99%. Resume não é oferecido para ele; Recheck é a saída.
- Se o Maglev não consegue retomar um download, a mensagem diz por quê e oferece Open.
- Resume all pula downloads que precisam de um Recheck primeiro.
- Quantidades em cartões estreitos são encurtadas para a linha caber.
- Um download que ainda está iniciando explica o que está esperando.

#### 0.31 · O que foi corrigido
- No Android 13 a 15, Back fechava o app de qualquer tela. Ele volta uma tela agora.
- Files were changed continuava aparecendo depois do Recheck. O scanner de mídia do Android e os players mudam a data de um arquivo sem mudar o arquivo; o Maglev agora só conta mudança de tamanho, e um Recheck que passa limpa o aviso de vez.
- Na página Stats, escolher um dia anterior voltava para hoje depois de um segundo enquanto algo baixava.
- A cidade do Pixel Train destaca o prédio do dia que você escolheu, não sempre o de hoje.

### 0.30notas de versão

#### 0.30 · O que há de novo
- Legendas. Encontre e salve legendas para seus vídeos, de 21 fontes gratuitas, sem conta. Funciona enquanto um vídeo ainda está baixando: o Maglev corresponde por nome e depois verifica se encaixa exatamente quando o arquivo termina. Toque no lápis para mudar o nome que ele pesquisa. A legenda é salva ao lado do vídeo para os players pegarem. Se já houver uma lá, você escolhe Replace ou Keep both. Escolha idiomas e fontes em Settings > Finding things > Subtitles.
- Receba legendas enquanto adiciona. Depois que você adiciona um filme ou episódio pela Search, a mensagem Added oferece Get subtitles. Adicione vários rápido e eles compartilham uma mensagem. Get subtitles for 3 abre uma lista em que você marca os que quer, e cada linha mostra qualidade e tamanho para distinguir dois lançamentos do mesmo filme. As telas de adicionar têm um interruptor Subtitles para aquela adição.
- Get subtitles for new videos, em Settings > Subtitles. Ativado, cada vídeo que você adiciona ganha legendas nos seus idiomas enquanto o Maglev está aberto, pela Search, links, feeds ou um magnet compartilhado. Uma correspondência próxima nunca é salva sem você: o cartão mostra um ? até você escolher.
- A página de cada download tem uma linha Subtitles que diz o que aconteceu em palavras (salva, correspondência próxima, nada encontrado ainda) com o único botão que cabe: Pick one, Edit name, Change ou Cancel.
- Downloads de link têm página própria, como torrents: progresso, velocidade, de onde o arquivo veio e onde está salvo. Se um link para de funcionar, a página diz por quê. Cole um link novo para o mesmo arquivo e toque em Update link para continuar de onde parou.
- Escolha quanto a página de um download mostra, em Settings > Appearance > Download page. Compact mostra a velocidade e o tempo restante. Detailed acrescenta quantidades, conexões e tempos. As prévias mostram os dois antes de você escolher.
- Transfers diz por que um download está retido (Wi-Fi only, bateria, agendamento, armazenamento cheio e mais), com um botão para aquela configuração.
- Deslize uma linha em Transfers para a direita para pausar ou retomar, ou para a esquerda para removê-la da lista. Os arquivos são mantidos. Desligue em Settings > Appearance.
- Cada cartão em Transfers pode mostrar um ícone do tipo de arquivo. Um torrent recebe o ícone do seu maior arquivo. Desligue em Settings > Appearance.
- A Search tem um controle deslizante de intervalo de tamanho, para ocultar resultados pequenos ou grandes demais.
- No navegador, deslize a barra de endereços para a esquerda ou direita para trocar de aba, ou para baixo para ver todas. Desligue em Settings > Browser.
- Backups podem incluir suas estatísticas. Marque Include stats quando exportar.
- Toda configuração pode ser encontrada com a busca de Settings.
- Depois de uma atualização, uma janela curta mostra o principal recurso novo. Desligue em Settings > Updates.

#### 0.30 · O que mudou
- Um cartão não diz mais Downloading quando nada está chegando. Antes de qualquer dado chegar ele diz Connecting to peers, com quantos encontrou. Quando os dados param por 5 segundos ele diz Waiting for peers. Links dizem Connecting to the server e Waiting for the server.
- Enquanto os dados chegam, um cartão mostra quanto está pronto ao lado da velocidade, por exemplo 320 MB of 2.1 GB · 2.1 MB/s.
- Quando um download não está andando, a página dele explica por quê: peers encontrados e conectados, trackers que responderam, há quanto tempo tenta ou quando os dados chegaram por último, e um botão Ask trackers again.
- A mensagem Added depois de uma adição em um toque fica acima da barra de abas, para os resultados que você está tocando não pularem. O botão de adicionar vira um indicador de carregamento enquanto adiciona, depois um ✓.
- Cada cartão em Transfers tem uma linha de status, para todos os cartões terem a mesma altura.
- O grupo Downloads em Settings agora se chama Transfers, como a aba. Sua primeira página é Adding and finishing.
- O navegador bloqueia mais truques. Um download que uma página inicia sozinha vai para a bandeja Files com um aviso. Páginas não podem encher seu histórico de Voltar para segurar você nelas. Scripts conhecidos de mineração de criptomoedas são bloqueados. Páginas abrem por HTTPS quando o site suporta, e caem para HTTP se o site não responder.
- Undo depois de remover uma linha dura o tempo que o tempo limite de acessibilidade do Android pedir, e nunca menos de 5 segundos.

#### 0.30 · O que foi corrigido
- Na Search, um torrent que você adicionou e depois removeu de Transfers ainda aparecia como adicionado. Você pode adicioná-lo de novo agora.
- Depois de Shut down, ou depois que o Maglev se fechou quando os downloads terminaram, adicionar um torrent falhava com "The download engine isn't running yet". O Maglev agora inicia o motor de novo quando você adiciona, retoma ou muda algo. Se não conseguir, ele diz por quê e oferece Start engine. Shut down continua desligado até você fazer algo.
- Pause all e Resume all na notificação não faziam nada se o Android tivesse fechado o Maglev em segundo plano. Agora eles iniciam o motor primeiro, e ambos aparecem quando uma transferência está rodando e outra está pausada.
- Tocar em uma página no navegador podia abrir pop-ups e pop-unders. Um toque agora abre uma janela nova só para o link que você tocou.
- O interruptor Transfer details em Settings > Appearance não mudava nada. Agora é Download page, e muda.
- Na página de um torrent, a linha de tempos encostava nas caixas acima.
- A página de um download de link concluído mostrava um traço em Time left. Agora diz Done.
- O Maglev podia falhar ao iniciar depois de Clear data quando arquivos de uma instalação anterior ainda estavam na pasta de downloads.

*- @Rahul482694 fez `npm test` funcionar em um checkout público novo: as verificações que precisam dos documentos de design privados agora são puladas com clareza quando esses documentos não existem, então qualquer pessoa pode rodar os testes antes de enviar uma mudança (#90).*

### 0.27notas de versão

#### 0.27 · O que há de novo
- Stats: veja o que você baixou, dia a dia. Abra em Settings > App > Stats. Um trenzinho corre pela semana; arraste-o para escolher um dia. Tempo gasto e velocidade média contam enquanto um download roda, não só quando termina. Nada sai do celular.
- Stop waiting for peers after: um torrent que nunca começa, sem ninguém compartilhando, agora desiste depois de 10 minutos, libera a vaga na fila e mostra "No one is sharing this yet" com Keep trying. O Maglev tenta de novo a cada hora. Mude o tempo, ou escolha Never, em Settings > Speed and sharing.
- O Maglev aparece como gerenciador de downloads externo em navegadores baseados no Kiwi, e downloads recebidos deles mantêm seus nomes de arquivo.

#### 0.27 · O que mudou
- Depois de uma busca, a contagem de resultados diz quantas fontes não responderam. Toque para ver quais e por quê.

#### 0.27 · O que foi corrigido
- Parts per download só funcionava com alguns servidores. Muitos sites (qualquer um com nginx) recebiam uma conexão na 0.26; agora recebem todas as partes que você definiu.
- Um site fora do ar para manutenção mostrava "Blocked by a bot check". Agora diz "Down for maintenance".
- Um link web digitado em Add torrent pedia para tocar em Get info duas vezes.
- No Android o teclado cobria os botões em janelas como New feed.

### 0.26notas de versão

#### 0.26 · O que há de novo
- Grandes downloads de link ficam mais rápidos: um arquivo é dividido em 4 partes que baixam ao mesmo tempo. Mude em Settings > Downloads > Parts per download (1, 2, 4 ou 8), ou para um download na janela dele. Um servidor que não consegue fazer isso recebe uma conexão, como antes.
- Livros eletrônicos gratuitos do Project Gutenberg e audiolivros gratuitos do LibriVox agora aparecem na Search. Eles são ativados para todos uma vez; desative-os em Search sources. Adicionar um deles abre a tela de download de link, já que são arquivos simples, não torrents.
- Quatro fontes de busca a mais, desativadas até você ativá-las em Search sources: ShowRSS (séries de TV), DistroWatch (Linux), ACG.RIP (anime) e U3C3 (adulto, oculto enquanto Hide adult está ativado).
- Cada lançamento no GitHub tem um arquivo SHA256SUMS, para você verificar um APK baixado com `sha256sum -c`.

#### 0.26 · O que mudou
- O The Pirate Bay mostra só uploaders que ele marca como VIP ou confiáveis. Desative Trusted uploaders only em Search sources para ver os uploads de todos.

#### 0.26 · O que foi corrigido
- O Maglev parava com "The connection port is already in use" quando outro app, como outro app de torrent, usava a porta 6881. Agora ele inicia em uma porta livre e avisa isso em Settings. Sua porta salva não é mudada.
- Back na Search, em Feeds ou em Settings fechava o app. Agora vai para Transfers, e Back em uma tela interna vai para a anterior.
- Um vídeo pausado mostrava o mesmo triângulo em dois botões. Play agora tem o próprio ícone de vídeo.
- Tocar em Settings logo depois de abrir o app podia fechá-lo.

### 0.25notas de versão

#### 0.25 · O que há de novo
- Pesquise suas configurações. Digite "wifi", "dark" ou "sd card" no topo de Settings e toque em um resultado para abrir a página dele. Erros de digitação também funcionam.
- Uma página Updates nova reúne atualizações do app e as listas que se atualizam sozinhas, então About é só sobre o Maglev: a estrela, Report a bug, o site, a licença (GPL-3.0) e as notas de versão da sua versão.
- Defina um limite de velocidade para um download de link na janela dele. O limite fica depois de reiniciar.
- Copie um link, abra o Maglev, e ele oferece baixá-lo. Desligue em Settings > Downloads se não quiser que o Maglev leia a área de transferência.
- Cole um info hash puro (40 ou 32 caracteres) para adicionar um torrent.
- Downloads falhos tentam de novo sozinhos depois de um atraso que você escolher, até 3 vezes, ou continuam tentando. Links expirados e armazenamento cheio não são tentados de novo.
- Hide from gallery mantém apps de fotos e vídeos de listarem os downloads do Maglev.
- Quatro cores de destaque a mais: Violet, Blue, Amber e Mint.

#### 0.25 · O que mudou
- Sort and filter na Search tem seções rotuladas, um interruptor para ocultar torrents que ninguém está compartilhando, e uma contagem do que é mostrado. Escolher uma ordem não fecha mais a janela.
- Result name lines mudou de Appearance para Search sources.
- Settings foi reagrupado em App, General, Finding things, Downloads, e Network and power. Uma página Downloads nova reúne adicionar downloads, tentar de novo para links e o que acontece quando downloads terminam. Speed & queue agora se chama Speed and sharing.
- Pink agora é um rosa-magenta, para não ser confundido com um erro.
- No modo Light o logotipo do Maglev é desenhado em tinta escura.
- A lista de Settings não mostra mais uma barra de rolagem o tempo todo.

#### 0.25 · O que foi corrigido
- No modo Light o logotipo era verde-claro em um fundo claro e difícil de ver.
- A linha de Settings dizia "Search providers" enquanto a página dizia "Search sources".

### 0.24notas de versão

#### 0.24 · O que há de novo
- Uma nova aba mostra Recent: as últimas 6 páginas que você visitou, mais recentes primeiro. Toque em uma para abri-la, ou em See all para a tela History. Com Save history desligado, ou nada visitado ainda, uma nova aba fica como antes.

#### 0.24 · O que mudou
- ⋮ no navegador funciona antes de uma página estar aberta. Em uma nova aba ele mostra History e Browser settings; os itens de página (Find in page, Text size, Desktop site, anúncios e pop-ups) aparecem quando uma página carrega.
- Bibliotecas e ferramentas de compilação atualizadas.

#### 0.24 · O que foi corrigido
- History só podia ser aberto por ⋮, e ⋮ não funcionava em uma nova aba, então você não conseguia chegar ao histórico até uma página carregar.

### 0.23notas de versão

#### 0.23 · O que há de novo
- Abas no navegador. Toque no número ao lado de ⋮ para ver suas abas, alternar entre elas, abrir uma nova ou fechá-las, com Undo. Suas abas voltam depois de reiniciar.
- Pressione e segure um link ou imagem para abri-lo em uma nova aba ou em uma aba em segundo plano, copiá-lo, compartilhá-lo ou baixá-lo. Pressione e segure um link magnet para adicionar o torrent.
- Pop-ups e redirecionamentos que você não tocou agora esperam por você, com Open, Block e Always allow on this site. Settings → Browser → Pop-ups and redirects tem Ask, Block without asking e Allow.
- Find in page e tamanho do texto, em ⋮ no navegador.
- O navegador guarda um histórico pesquisável, em ⋮ → History. Páginas que você visitou aparecem enquanto você digita na barra de endereços. Limpe a última hora, hoje, os últimos 7 dias ou tudo, ou ative "Clear history when Maglev closes".
- O Maglev se atualiza sozinho. Ele verifica uma vez por dia, e Settings → About tem Check for updates. Escolha se ele só avisa, baixa no Wi-Fi e pergunta antes de instalar (o padrão), ou instala sozinho. O Android pede que você confirme a primeira atualização. Instalações do F-Droid, Obtainium ou outra loja continuam atualizando por essa loja.
- A lista de bloqueio de anúncios, os endereços das fontes de busca e os trackers padrão são atualizados uma vez por dia sem atualizar o app, incluindo listas de anúncios que você adicionou. Settings → About → Updates tem Check now para cada um.
- Report a bug, em Settings → About, abre uma issue no GitHub com sua versão do Maglev, versão do Android e celular preenchidos.

#### 0.23 · O que mudou
- A barra na parte de baixo do navegador sumiu, então as páginas usam a tela inteira. Files e a contagem de downloads flutuam sobre a página.
- Cartões de download, stream e lote no navegador são menores e seguem o estilo escuro do app. O número de anúncios bloqueados em uma página foi para ⋮.
- Clear browsing data deixa você escolher histórico, cookies e dados de sites, ou cache.
- Result name lines mudou de Search providers para Settings → Appearance.
- Uma aba que você não está olhando é pausada, então o vídeo e o som dela param até você voltar para ela.
- Links que abrem outro app (um link da Play Store ou de mapas, por exemplo) perguntam primeiro, e só quando você os tocou.
- Um pop-up que você permite abre como uma nova aba. Alguns pop-ups de login e pagamento esperam responder à página que os abriu e podem não terminar. Se um travar, use a própria página de login do site.
- De vez em quando, depois que um download termina, o Maglev pergunta se você daria uma estrela no GitHub. "Not now" espera um mês, e "Don't ask again" significa nunca.

#### 0.23 · O que foi corrigido
- Depois que você iniciava um download pelo navegador, o aviso "Added to Transfers." com View não aparecia.
- Uma página podia abrir muitas janelas ocultas de uma vez e deixar o Maglev lento. Agora no máximo três são tratadas ao mesmo tempo.

### 0.22notas de versão

#### 0.22 · O que há de novo
- Abas no navegador. Toque no número ao lado de ⋮ para ver suas abas, alternar entre elas, abrir uma nova ou fechá-las. Fechar uma aba, ou todas, pode ser desfeito por alguns segundos. Suas abas voltam depois de reiniciar.
- Pressione e segure um link ou imagem para abri-lo em uma nova aba ou em uma aba em segundo plano, copiá-lo, compartilhá-lo ou baixá-lo. Pressione e segure um link magnet para adicionar o torrent.
- Pop-ups e redirecionamentos que você não tocou agora esperam por você. Um cartão diz o que a página está tentando abrir, com Open, Block e Always allow on this site. Settings → Browser → Pop-ups and redirects tem Ask, Block without asking e Allow, e uma lista dos sites que você permitiu.
- Find in page, em ⋮. Mostra quantas correspondências existem, com cima e baixo para passar entre elas.
- Tamanho do texto para páginas web, em ⋮ ou Settings → Browser, de 50% a 200%.
- O Maglev pode se atualizar. Ele verifica uma versão nova uma vez por dia, e Settings → About tem Check for updates. Escolha se o Maglev só avisa, baixa no Wi-Fi e pergunta antes de instalar (o padrão), ou instala sozinho. O Android pede que você confirme a primeira atualização. Se você instalou o Maglev pelo F-Droid, Obtainium ou outra loja, essa loja continua atualizando.
- Report a bug, em Settings → About, abre uma issue no GitHub com sua versão do Maglev, versão do Android e celular já preenchidos.

#### 0.22 · O que mudou
- Result name lines mudou de Search providers para Settings → Appearance, como "Search results: name lines".
- Uma aba que você não está olhando é pausada, então os vídeos e sons dela param até você voltar para ela.
- Com Save history desligado, abas abertas também não são salvas. Com "Clear history when Maglev closes" ativado, as abas também são limpas.
- Links que abrem outro app (por exemplo, um link da Play Store ou de mapas) agora perguntam primeiro, e só quando você os tocou.
- Um pop-up que você permite abre como uma nova aba. Alguns pop-ups de login e pagamento esperam responder à página que os abriu, e podem não terminar assim. Se um travar, use a própria página de login do site.

#### 0.22 · O que foi corrigido
- Uma página podia abrir muitas janelas ocultas de uma vez e deixar o Maglev lento. Agora no máximo três são tratadas ao mesmo tempo e o resto é bloqueado.

### 0.21notas de versão

#### 0.21 · O que há de novo
- O navegador guarda um histórico das páginas que você abre. Abra em ⋮ → History, ou em Settings → Browser → History. Pesquise, toque em uma página para abri-la de novo, ou remova uma página ou todas as páginas de um site, com Undo.
- Enquanto você digita na barra de endereços, páginas do seu histórico aparecem abaixo. Toque em uma para abri-la.
- Limpe o histórico da última hora, de hoje, dos últimos 7 dias ou de todo o período.
- "Clear history when Maglev closes" em Settings → Browser limpa o histórico quando você fecha o Maglev, e de novo quando ele abre da próxima vez. Vem desativado por padrão.
- Desligue Save history para parar de guardar páginas novas, ou Suggest from history para ocultar as sugestões da barra de endereços.
- O histórico fica no celular. Não é enviado a lugar algum e não entra em backups. Páginas com mais de 90 dias são removidas.

#### 0.21 · O que mudou
- A barra na parte de baixo do navegador sumiu, então as páginas usam a tela inteira. Files e a contagem de downloads flutuam sobre a página.
- O número de anúncios e rastreadores bloqueados em uma página agora fica no menu ⋮, na opção de anúncios.
- Baixar um arquivo ou stream pelo navegador abre um cartão menor sobre a página em vez de uma janela na tela inteira.
- Avisos como "Added to Transfers." usam o mesmo estilo de cartão escuro do resto do app.
- Clear browsing data deixa você escolher o que limpar: histórico, cookies e dados de sites, ou cache.

#### 0.21 · O que foi corrigido
- Depois que você iniciava um download pelo navegador, o aviso "Added to Transfers." com View não aparecia.

### 0.20notas de versão

#### 0.20 · O que há de novo
- Resultados de busca mostram o nome completo do torrent em duas linhas, para você ler a resolução, o codec e o grupo de lançamento antes de adicionar um. Escolha 1, 2 ou 3 linhas, ou o nome completo, em Settings → Search sources → Result name lines.
- No navegador, cada arquivo que o Maglev encontra mostra seu tamanho. Streams mostram uma estimativa marcada com "~", e "a dash" significa que o site não informa.
- A lista de arquivos do navegador abre em Video quando a página tem um, nomeia a página de onde cada arquivo veio e oculta arquivos minúsculos (toque em "hidden" para vê-los).
- Remova um arquivo ou limpe a lista, com Undo. "Scan again" traz tudo da página de volta.
- Pressione e segure um arquivo para selecionar vários e baixá-los juntos.
- Arquivos que você já tem mostram "In Transfers", e o navegador mostra quantos estão baixando.
- Salve um download em uma subpasta sem mudar para onde os outros vão.

#### 0.20 · O que mudou
- A barra de velocidade total e o botão Pause all acima das suas transferências ficam ocultos por padrão. Ative de novo em Settings → Appearance → Speed totals. Pause all continua na notificação.
- A lista de arquivos do navegador agora mostra só os arquivos da página que você está vendo. Antes ela guardava arquivos de todas as páginas que você abria.
- O Maglev não pede mais ao Android as permissões de "draw over other apps" nem de impressão digital. Ele nunca as usava.

### Primeiras versões

0.19 0.17 0.16 0.15 0.14 0.13 0.12 0.11 0.10 0.9 0.8 0.6 0.5 0.1

### 0.19notas de versão

#### 0.19 · O que há de novo
- Compartilhe um magnet, um arquivo .torrent ou um link de arquivo com o Maglev de qualquer app. Um cartão pequeno mostra o que é e adiciona com um toque, sem abrir o Maglev.
- Ative "Add without asking" em Settings → Downloads para pular o cartão. Uma página web ainda pergunta, e abre o navegador do Maglev para encontrar vídeos nela.
- Abra arquivos .torrent com o Maglev a partir de um gerenciador de arquivos.
- Acompanhe um título: o Maglev verifica a cada 1, 6 ou 24 horas (só no Wi-Fi, a menos que você permita dados móveis) e avisa quando algo novo aparece. Inicie um pela Search, ou peça ao Assistant.
- Backup e restauração em Settings: suas configurações, fontes de busca, torrents e downloads em um arquivo. Chaves de API nunca são incluídas.
- Reproduza um vídeo enquanto baixa, pelo cartão ou pela tela dele.
- O Maglev pausa downloads antes de o celular ficar sem espaço (mantém de 500 MB a 1 GB livre) e os retoma quando o espaço volta. Free up space lista downloads concluídos que você pode apagar.
- Conversas do Assistant são salvas e voltam depois de reiniciar. Uma resposta cortada pela reinicialização oferece Retry.

#### 0.19 · O que mudou
- Quando algo dá errado em uma tela, o Maglev mostra uma tela de erro com Reload em vez de fechar. About → Copy crash report copia o que aconteceu, mantido só no celular.
- "Storage full" fica igual em torrents e downloads de link, com um botão Free up space.
- O tamanho de um torrent conta só os arquivos que você mantém, até o byte.
- Apagar um torrent e seus arquivos mostra a quantidade real liberada, incluindo arquivos que você pulou.

#### 0.19 · O que foi corrigido
- Um link compartilhado com o Maglev enquanto ele estava fechado não se perde mais.
- Um torrent concluído não mostra mais "Files changed" depois que o Maglev reinicia.
- A barra Pause, Resume e Delete em Transfers não tem mais espaço extra embaixo.
- Play em um download pausado por armazenamento diz para liberar espaço, não para retomá-lo.

### 0.17notas de versão

#### 0.17 · O que há de novo
- O Assistant mostra uma pequena linha "Thinking…" enquanto trabalha, para você saber que não travou.
- Um ponto na aba Assistant avisa que uma resposta terminou enquanto você estava em outro lugar.

#### 0.17 · O que mudou
- O Assistant continua trabalhando quando você troca de aba ou sai do app.
- A lista Steps abre sozinha enquanto uma etapa roda e mostra progresso ao vivo, como "Knaben answered · 12 of 28 sources".
- Cada etapa concluída mantém seu detalhe, como quantos resultados voltaram.
- O Assistant procura só o título. Palavras como "best", "movie" ou "torrents" não fazem mais parte da busca.

#### 0.17 · O que foi corrigido
- Stop funciona na hora, mesmo enquanto o Assistant ainda está conectando.
- Pedir por "prime time" agora encontra Primetime, e não mostra mais outros filmes que compartilham uma das palavras.

### 0.16notas de versão

#### 0.16 · O que há de novo
- Filtre a lista em Settings → Search sources por categoria, como Movies, Anime ou Books.
- O ícone da aba Browser agora tem uma animação própria, como as outras abas.

#### 0.16 · O que mudou
- About agora é a primeira linha em App em Settings.
- Settings mostra a barra de rolagem, um esmaecimento mais forte no fim, e uma dica More abaixo que fica até você rolar até o fim uma vez.
- Fechar uma janela, como Sort and filter ou o menu de adicionar, devolve o TalkBack ao botão que a abriu.
- O TalkBack diz o que aconteceu: "Searching 28 sources", o número de resultados quando uma busca termina, "Added", "Removed" para uma busca recente, e para onde uma aba se moveu depois de reordenar.
- O progresso da busca não é mais lido a cada mudança de contagem.
- Categorias, ordens e escolhas de fonte são lidas como um grupo de escolher uma.
- A lista de buscas recentes e a linha de verificação rápida aparecem suavemente em vez de pular na tela.
- Números que mudam, como a contagem da busca e a idade do upload, não se deslocam mais enquanto atualizam.

#### 0.16 · O que foi corrigido
- No tema claro, o texto no ingresso de estrela do GitHub é mais fácil de ler.
- As listas de peers e trackers nos detalhes de um torrent mantêm a posição do TalkBack quando atualizam.

### 0.15notas de versão

#### 0.15 · O que há de novo
- Cada resultado de busca mostra que tipo de arquivo é (vídeo, música, livro, app, jogo) com um ícone, e diz há quanto tempo foi enviado.
- Toque na caixa de busca para ver suas buscas recentes.
- Quando uma fonte precisa de uma verificação rápida, a Search mostra uma linha com um botão Fix, e Settings → Search sources lista essas fontes no topo com um ? para tocar.
- Pressione e segure uma aba e arraste para reordenar suas abas em Settings → Appearance → Tabs.
- Um ingresso de estrela em Settings → About abre o Maglev no GitHub.

#### 0.15 · O que mudou
- A Search ficou mais calma: antes de você pesquisar ela mostra só a caixa e as categorias, e os resultados começam logo abaixo de uma linha com a contagem e a ordem. Para ver resultados de uma única fonte, use Sort and filter.
- Enquanto pesquisa, uma linha e uma barra fina mostram quantas fontes responderam.
- O botão Browser na Search é menor, e fica oculto quando o Browser tem aba própria.
- A tela Transfers vazia começa com Add a link, com Search e Browser abaixo.
- Settings mostra uma dica na primeira vez de que há mais configurações mais abaixo.

#### 0.15 · O que foi corrigido
- As prévias de ícones escuros do app, como Mono, não se misturam mais com o fundo.

### 0.14notas de versão

#### 0.14 · O que há de novo
- Escolha seu ícone de app entre 20 modelos em Settings → Appearance → App icon.
- Mostre, oculte e reordene as abas em Settings → Appearance → Tabs. O navegador agora pode ter aba própria.
- A aba Feeds mostra quantos itens novos estão esperando.
- Toque em um resultado de busca para ver os detalhes antes de adicioná-lo.
- "Download now on mobile data" inicia um download com Wi-Fi only ativado, e "Resume anyway" reinicia um que suas regras pausaram.

#### 0.14 · O que mudou
- Settings está agrupado em App, Finding things, Downloads e Connection. Interface agora se chama Appearance, Bandwidth e Torrents & queue são uma página só chamada Speed & queue, e as notificações têm página própria.
- Torrents concluídos param de compartilhar nos dados móveis. Ative Settings → Network → Share on mobile data para continuar compartilhando.
- Transfers é uma única lista ordenada. Torrents concluídos que ainda compartilham mostram "Done · Seeding", e Clear finished fica no menu de ordem.
- Mensagens como "Added" agora aparecem em todas as telas, não só em Transfers.
- Salvar um arquivo pelo navegador mostra para qual pasta ele vai, e avisa quando você está em dados móveis.
- Settings usa palavras mais simples.

#### 0.14 · O que foi corrigido
- Fechar o seletor de qualidade não limpa mais o link que você estava adicionando.
- Itens marcados como novos em Feeds continuam marcados até você vê-los, e Feeds atualiza quando você abre a aba.

### 0.13notas de versão

#### 0.13 · O que há de novo
- O botão + abre um menu: colar ou digitar um link, abrir um arquivo .torrent, pesquisar ou abrir o navegador.
- A tela de adicionar aceita links web comuns além de torrents. Você pode renomear um link e escolher onde ele salva antes de adicionar.
- Cada download mostra seu tamanho e progresso, por exemplo "412 MB of 1.2 GB · 34%".
- Open folder está em todo download em Transfers, e downloads de link concluídos podem ser abertos e compartilhados como torrents.
- Nos dados móveis, a tela de adicionar mostra o tamanho antes de você começar.
- Escolha um estilo de fonte em Settings: Clean, Retro ou Mono.
- Telas de boas-vindas novas, com uma pequena animação de trem.

#### 0.13 · O que mudou
- Tamanhos leem "412 MB" em vez de "412.0 MB".
- A velocidade no topo de Transfers agora inclui downloads de link.

#### 0.13 · O que foi corrigido
- Depois de uma instalação nova ou de limpar o armazenamento do app, o Maglev podia abrir o navegador em vez das telas de boas-vindas.
- A notificação de download não desaparece mais quando só downloads de link estão rodando.
- Paste link funciona na tela Transfers vazia.

### 0.12notas de versão

#### 0.12 · O que há de novo
- Uma tela Browser com barra de endereços, voltar e recarregar. A bandeja Files dela lista os vídeos, áudios, imagens e documentos de uma página, para você baixar um.
- Bloqueio de anúncios no navegador, com um interruptor para permitir anúncios em um site, e um botão de atualizar em Settings → Browser.
- Salve streams HLS e DASH como um único arquivo, depois de escolher a qualidade e o áudio.
- Acompanhe uma série pela Search, e os episódios novos dela aparecem em Feeds.
- Open, Share e Open folder na tela de detalhes de um download concluído.

#### 0.12 · O que mudou
- Cada ícone de aba faz um pequeno movimento em pixels quando você o seleciona.
- Toques respondem na hora, e pausar, retomar e remover mudam a linha imediatamente.
- Transfers e Search rolam mais suavemente.
- Transfers para de atualizar o tempo todo quando nada está se movendo.
- O Assistant pode classificar resultados por idioma do áudio e legendas.

#### 0.12 · O que foi corrigido
- Uma linha reciclada em Transfers não mostra mais o tempo restante de outro torrent.

### 0.11notas de versão

#### 0.11 · O que há de novo
- O Assistant pode navegar por torrents novos ou populares por tipo e período.
- O Assistant pode fazer uma pergunta a você antes de agir.
- Uma janela "What the Assistant can do" lista as habilidades dele.
- Links nas respostas do Assistant abrem Transfers com o filtro dele, ou Search com a consulta dele.
- Escolha um modelo gratuito específico do OpenRouter para o Assistant.

#### 0.11 · O que mudou
- A conversa do Assistant mostra cada etapa que ele dá.
- O Assistant responde de forma mais breve, e não diz que algo está pronto até você confirmar.
- O Assistant avisa quando o limite diário gratuito do OpenRouter é atingido.

#### 0.11 · O que foi corrigido
- A caixa de texto do Assistant fica acima do teclado.
- Uma busca por um título que você já tem aponta para aquele download em vez de adicioná-lo de novo.
- O Assistant ignora resultados de busca cujos nomes tentam dar instruções a ele.

### 0.10notas de versão

#### 0.10 · O que há de novo
- Baixe qualquer link web, não só torrents, com pausa, retomada e nova tentativa.
- Abra um download de link concluído pela linha dele em Transfers.
- Downloads de link têm um filtro próprio em Transfers.
- Permita que este aparelho baixe de links em seus próprios servidores na rede local.

#### 0.10 · O que mudou
- Links compartilhados de outros apps esperam um toque antes de serem adicionados.
- O Assistant usa os modelos gratuitos do OpenRouter por padrão, e você pode escolher outro modelo.
- O Assistant funciona melhor com TalkBack e texto grande.

#### 0.10 · O que foi corrigido
- Copiar um download nunca sobrescreve um arquivo que já está lá.
- Pause all agora também pausa downloads que suas regras já tinham pausado.
- Um link bloqueado pelas suas configurações de rede oferece um botão Open settings.

### 0.9notas de versão

#### 0.9 · O que há de novo
- Toque na marca do Maglev no cabeçalho ou na tela About para mandar o trem atravessar a tela e voltar, com uma leve vibração.

#### 0.9 · O que mudou
- A animação do trem está mais elegante e cabe melhor em tamanhos pequenos.

### 0.8notas de versão

#### 0.8 · O que há de novo
- Uma aba Assistant que pode encontrar e adicionar torrents para você. Vem desativada por padrão, então ative em Settings. Conecte com login do OpenRouter ou sua própria chave.
- Um novo logotipo do trem do Maglev no ícone do app e dentro do app, com o trem passando no cabeçalho de Transfers e durante a configuração inicial.
- A Search tem mais fontes, incluindo anime, jogos, livros e sites regionais.

#### 0.8 · O que mudou
- As configurações de provedor na Search ficam acima das listas que elas mudam.
- O ícone de Settings é uma engrenagem em pixels.
- A barra de abas não mostra mais um efeito de ondulação quando você toca em uma aba.

#### 0.8 · O que foi corrigido
- Depois que você remove um arquivo no app, o aviso Files changed não aparece mais por engano.
- Botões de ícone não mostram mais uma caixa quadrada quando pressionados.
- A barra de seleção de arquivos na tela de detalhes de um torrent quebra em duas linhas, para os rótulos caberem.

### 0.6notas de versão

#### 0.6 · O que há de novo
- Adicione ou remova trackers de um torrent enquanto ele roda.
- Salve o arquivo .torrent de um torrent, ou compartilhe-o.
- Remove file apaga os dados daquele arquivo e mantém o resto do torrent baixando.
- Torrents que listam servidores web também podem baixar desses servidores.
- A Search inclui EZTV para séries de TV, e SubsPlease e AnimeTosho para anime.

#### 0.6 · O que mudou
- Torrents privados mantêm seus trackers.

### 0.5notas de versão

#### 0.5 · O que há de novo
- Pesquise torrents pela aba Search, com categorias, ordenação e uma lista de fontes ao vivo.
- Resultados de fontes frequentemente inseguras trazem um aviso, e você confirma antes de adicionar um.
- Defina um limite de velocidade para um torrent, e mova os arquivos de um torrent para outra pasta.
- Baixe automaticamente itens novos de feeds que correspondem às regras que você definiu.
- Um download concluído envia um alerta que abre o torrent.
- Escolha quais arquivos baixar em um torrent, com uma prioridade para cada um.
- Um link magnet mostra os peers encontrados enquanto carrega, e você pode começar agora ou escolher arquivos.
- O espaço livre é verificado antes de um download começar.
- No Android 16 ou posterior, o progresso do download aparece como um Live Update na notificação.

#### 0.5 · O que mudou
- O ícone do app é novo, e todos os ícones usam um único estilo em pixels.
- Pause e resume respondem na hora, e as velocidades são suavizadas.
- Cada arquivo de um torrent mostra seu próprio estado.

#### 0.5 · O que foi corrigido
- Velocidades muito lentas não mostram mais "undefined/s".
- O 0 (sem limite) de um agendamento não substitui mais um limite real.
- Os limites de velocidade valem com mais precisão, sem um segundo inteiro de pico extra.
- Títulos da busca mostram caracteres como & como texto normal.

### 0.1notas de versão

#### 0.1 · O que há de novo
- Adicione um torrent por um link magnet ou um arquivo .torrent, e escolha quais arquivos baixar.
- A tela Transfers mostra o progresso e a velocidade de cada download, com pausar, retomar e remover.
- Pesquise seus downloads pela tela Transfers.
- Escolha a pasta em que os downloads são salvos.
- Gerencie a fila de downloads em espera.
- Veja quanto espaço livre resta no aparelho.
- Vibração leve ao tocar.
