# Referência de configurações do Maglev

_Índice completo das 39 telas de Settings e 245 opções do Maglev para Android, com explicações em linguagem simples e padrões._

Use a caixa de busca no topo da aba **Settings** do Maglev para ir direto a qualquer opção e destacá-la. Esta página lista todas as 245 opções em 39 telas.

## About

| Opção | Seção | Notas |
|---|---|---|
| Help and guides | General | Abre o guia do usuário do Maglev no navegador. |
| Report a bug | General | Abre o formulário de bug do GitHub com a versão do app e os dados do celular preenchidos. Inclua o log de depuração ou o relatório de falha quando puder. |
| Export debug log | General | Cria um log de depuração e abre a folha de compartilhamento, depois de um aviso de que ele pode conter nomes de arquivos e endereços de sites. Use quando relatar um bug e compartilhe só com alguém de confiança. |
| Built by Kaos | General | Dá crédito ao desenvolvedor, Kaos, e abre o código-fonte do Maglev no GitHub. |
| Reddit community | General | Abre r/MaglevDownloader, a comunidade do Maglev no Reddit. |
| Support Maglev | General | Abre as formas de apoiar o Maglev: GitHub Sponsors, Ko-fi e UPI. Use se quiser ajudar a manter o Maglev grátis e sem anúncios. |
| Clear crash log | General | Apaga o log de falhas salvo neste celular. Só aparece quando existe um log de falhas. |
| Website | General | Abre o site do Maglev no navegador. Só aparece quando a versão inclui um endereço de site. |
| Privacy policy | General | Abre a política de privacidade no navegador. Só aparece quando a versão inclui um endereço da política de privacidade. |
| Open-source license | General | Mostra a GPL-3.0 e abre a página de licenças. |
| Source code on GitHub | General | Abre o código-fonte do Maglev no GitHub. |
| Copy crash report | General | Copia o relatório de falha para você colar em um relato de bug. Só aparece quando existe um log de falhas. |
| Clear slow start notes | General | Remove as notas de início lento registradas. |
| Copy slow start report | General | Copia o relatório de início lento para a área de transferência, pronto para colar em um relato de bug. |

## Adding and finishing

| Opção | Seção | Notas |
|---|---|---|
| Close when done | When downloads finish | Fecha o Maglev depois que o último download termina. Padrão: Off. |
| Resume after restart | When downloads finish | Continua os downloads depois que o celular reinicia ou o Maglev é atualizado. Padrão: On. |
| Start shared links right away | Adding downloads | Inicia na hora os magnets, arquivos .torrent e links de arquivo compartilhados com todos os seus arquivos, sem cartão. Padrão: Off. Um arquivo .torrent aberto por um gerenciador de arquivos ainda pergunta quais arquivos, e páginas web ainda mostram o cartão. |
| Ask about copied links | Adding downloads | Pergunta se deve baixar um link da sua área de transferência quando você abre o Maglev. Padrão: On. O Android mostra um aviso quando o Maglev lê a área de transferência. |
| Parts per download | Link downloads | Em novas instalações, Auto ajusta o número de conexões. Você pode escolher até 32 partes. Após a atualização, sua escolha é mantida até o limite de 32, ou 8 se você não tiver escolhido. |
| Video stream parts at once | Link downloads | Define quantos pedaços de um stream de vídeo são buscados ao mesmo tempo. Padrão: 6. Mais podem ser mais rápidos em uma conexão rápida e usam mais memória. |
| Retry failed downloads | Link downloads | Define a espera antes de um download de link falho tentar de novo sozinho, de 1 a 1440 minutos, ou Off. Padrão: 5 min. Só downloads que falharam por conexão ruim ou servidor ocupado tentam de novo. |
| Retry with no limit | Link downloads | Continua tentando um download falho com a mesma espera em vez de parar depois de três tentativas. Padrão: Off. Só aparece quando Retry failed downloads não está em Off. |

## Advanced network

| Opção | Seção | Notas |
|---|---|---|
| Incoming port | Connection | A porta em que o Maglev escuta conexões de recebimento de peers, de 1024 a 65535. Padrão: 6881. |
| UPnP | Connection | Pede ao roteador que abra a porta de entrada automaticamente. Padrão: On. |
| DHT | Connection | Encontra peers sem tracker por meio da tabela de hash distribuída. Padrão: On. |
| Local peer discovery | Connection | Encontra peers do mesmo torrent na sua rede local. Padrão: On. |
| SOCKS5 proxy | Proxy | Envia tráfego de peers e da web por um proxy SOCKS5. Padrão: Off. |
| Host | Proxy | O endereço do proxy SOCKS5. Padrão: 127.0.0.1. |
| Port | Proxy | A porta em que o proxy SOCKS5 escuta. Padrão: 1080. |
| Username | Proxy | O nome de usuário de um proxy que precisa de login. Padrão: None. |
| Password | Proxy | A senha de um proxy que precisa de login. Padrão: None. |
| Encrypt peer connections | Encryption | Escolhe se as conexões de peers são criptografadas quando possível, sempre ou nunca. Padrão: When possible. |
| Block bad addresses | IP blocklist | Bloqueia peers cujos endereços estão no arquivo de lista de bloqueio que você escolher. Padrão: Off. |

## Appearance

| Opção | Seção | Notas |
|---|---|---|
| Mode | General | Define o visual do app: OLED, Dim, Light ou System. Padrão: OLED. Escolha System para seguir a configuração clara ou escura do celular. |
| Accent | General | Escolhe a cor de destaque usada em botões, estados ativos e progresso. Padrão: Lime. |
| Font | General | Escolhe o estilo de fonte da interface: Clean, Retro ou Mono. Padrão: Clean. Vale assim que você escolhe. |
| Download page look | General | Escolhe quanto cada download mostra na página de download: Compact ou Detailed. Padrão: Compact. Detailed acrescenta quantidades, conexões e tempos. |
| Transfer name lines | General | Define quantas linhas um nome longo de transferência pode usar no cartão, ou Full name para mostrar tudo. Padrão: 2. |
| File name lines | General | Define quantas linhas um nome longo de arquivo ou pasta pode usar na lista de arquivos de um torrent, ou Full name para mostrar tudo. Padrão: 2. |
| Speed totals | General | Mostra a velocidade total de download e upload acima das suas transferências, com Pause all. Padrão: Off. |
| Tabs | General | Escolhe quais abas aparecem na barra e em que ordem; Transfers e Settings sempre aparecem. Padrão: Feeds fica oculta. A aba Assistant só aparece enquanto o Assistant está ativado em Settings. |
| Reorder tabs | General | Abre uma janela em que você move as abas para cima ou para baixo para mudar a ordem. |
| App icon | General | Escolhe o ícone de início que o Maglev usa na tela inicial. Padrão: Teal. Só no Android; a mudança aparece depois que você sai do Maglev. |
| Swipe to pause or remove | General | Permite deslizar um download para a direita para pausar ou retomar, ou para a esquerda para removê-lo da lista. Padrão: On. Remover um download da lista mantém os arquivos. |
| Vibration | General | Liga ou desliga vibrações curtas em toques, em downloads que iniciam e em downloads que terminam. Padrão: On. A vibração de notificação é definida nas configurações do Android. |
| Show file type icons in Transfers | General | Mostra um ícone do tipo de arquivo em cada download em Transfers. Padrão: On. |

## Assistant

| Opção | Seção | Notas |
|---|---|---|
| Assistant | General | Adiciona a aba Assistant; desativado, a aba fica oculta e nada é enviado a lugar algum. Padrão: Off. |
| Tokens used | General | Os tokens que o Assistant enviou e recebeu neste celular, com entrada e saída na segunda linha. Aparece só depois do primeiro uso. |
| Show the usage notice again | General | Traz de volta o aviso de uso na próxima vez que você abrir a aba Assistant. Só aparece depois que você aceitou o aviso uma vez. |
| Address | Provider | O endereço do computador que roda seu próprio servidor compatível com OpenAI, como o Ollama. Aparece para o provedor Custom, em que http é permitido em um endereço privado. |
| Use another provider or paste a key | Provider | Abre o formulário de provedor para escolher um provedor, colar a chave de API, escolher um modelo e testá-lo. A chave fica no armazenamento seguro. |

## Auto-download

| Opção | Seção | Notas |
|---|---|---|
| Download new items automatically | General | Verifica seus feeds em segundo plano e adiciona torrents correspondentes. Padrão: Off. |
| Check every | General | Com que frequência a verificação em segundo plano roda enquanto o download automático está ativado. Padrão: 30 min. |
| Add rule | Rules | Abre o editor de regras para escolher quais itens novos dos feeds são baixados e de quais feeds. |
| Check now | Status | Faz uma verificação de feeds na hora em vez de esperar a próxima; o status acima mostra o que encontrou. |
| Open Feeds | Rules | Abre a aba Feeds, onde você acompanha feeds; ela substitui Add rule até você acompanhar um. |
| Skip episodes I already have | Rules | Adiciona cada episódio uma vez, mesmo quando outras qualidades dele aparecem; desativado, adiciona todo item correspondente. Padrão: On. |
| Start paused | Rules | Os torrents adicionados esperam até você retomá-los. Padrão: Off. |
| Rule is on | Rules | Se esta regra roda; desativada, ela fica na lista mas não adiciona nada. Padrão: On. |

## Backup and restore

| Opção | Seção | Notas |
|---|---|---|
| Export backup | General | Salva suas configurações, favoritos, listas, torrents e downloads em um arquivo de backup, sem senhas, chaves de API ou tokens. Faça antes de trocar de celular ou depois de configurar tudo do seu jeito. |
| Restore from backup | General | Abre um arquivo de backup e mostra o que ele contém para você escolher o que restaurar. |
| Settings | What to restore | Restaura suas configurações, preferências do navegador, favoritos e suas escolhas de atualizações e listas. Substitui as configurações deste celular depois que você confirma. |
| Search sources | What to restore | Restaura suas fontes de busca e quais estão ativadas. |
| Feeds, rules and watched titles | What to restore | Restaura seus feeds, suas regras de download automático e os títulos que você acompanha. |
| Schedule | What to restore | Restaura seus downloads agendados e suas regras. |
| Assistant | What to restore | Restaura suas preferências do assistente. |
| Torrents | What to restore | Adiciona de novo os torrents do backup, pausados. Os arquivos não estão no backup, então o Maglev verifica a pasta salva primeiro. |
| Downloads | What to restore | Adiciona de novo os downloads do backup, pausados. Os arquivos não estão no backup, então o Maglev verifica a pasta salva primeiro. |
| Include stats | General | Adiciona suas estatísticas de downloads ao backup, incluindo os nomes do que você baixou e os sites de onde veio. Padrão: Off. |
| Stats | What to restore | Restaura as estatísticas salvas no arquivo de backup. Só aparece quando o arquivo tem estatísticas. |

## Browser

| Opção | Seção | Notas |
|---|---|---|
| Bookmarks | Your pages | Abre suas páginas salvas, onde você pode pesquisar, renomear ou remover. |
| Import bookmarks | Your pages | Adiciona favoritos de um arquivo HTML ou de um ZIP do Safari. |
| Export bookmarks | Your pages | Salva seus favoritos como um arquivo HTML que outros navegadores podem importar. |
| History | Your pages | Abre as páginas que você visitou, agrupadas por dia. |
| General | Browsing | Abre as configurações gerais do navegador: mecanismo de busca, tamanho do texto, páginas, links e abas. |
| Start page | Browsing | Abre as configurações da página inicial para sites muito visitados e favoritos. |
| Privacy and site data | Privacy and safety | Abre as configurações de navegação privada, histórico, cookies e limpeza de dados. |
| Ads and pop-ups | Privacy and safety | Abre as configurações de bloqueio de anúncios, listas de filtros, sites permitidos e pop-ups. |
| Found files and security | More | Abre os interruptores de arquivos encontrados e segurança. |

## Browser · Ads and pop-ups

| Opção | Seção | Notas |
|---|---|---|
| Ad blocking | Ads | Bloqueia anúncios e rastreadores nas páginas que você abre. Padrão: On. Desative só quando um site não funcionar com o bloqueio. |
| Allowed sites | Ads | Sites em que o bloqueio está desligado, para os anúncios e rastreadores deles carregarem. Remova um site aqui para bloquear nele de novo. |
| Ask me | Pop-ups and redirects | Pergunta com um cartão antes de um pop-up abrir; é o padrão. |
| Always block | Pop-ups and redirects | Bloqueia pop-ups e redirecionamentos sem perguntar. |
| Always allow | Pop-ups and redirects | Deixa pop-ups abrirem em uma nova aba sem perguntar. |
| Sites with their own setting | Pop-ups and redirects | Todos os sites em que você definiu regras de pop-up ou redirecionamento só para aquele site. |
| Filter lists | Ads | Abre as listas que decidem o que é bloqueado, com um interruptor para cada uma. Abra para ativar ou desativar uma lista, ou para atualizá-las. |
| Blocked pop-ups | Pop-ups and redirects | Lista os pop-ups bloqueados por site, onde você pode desbloqueá-los ou permiti-los em vez disso. |

## Browser · Allowed sites

| Opção | Seção | Notas |
|---|---|---|
| Search sites | General | Filtra os sites permitidos conforme você digita parte de um endereço. |
| Blocking on this site | General | Os sites em que Blocking on this site está desativado, para os anúncios deles carregarem. Desative para um site pelo menu ⋮ da página e remova-o aqui para bloquear nele de novo. |

## Browser · Blocked pop-ups

| Opção | Seção | Notas |
|---|---|---|
| Search sites | General | Filtra a lista de pop-ups bloqueados por site ou pelo endereço de um link bloqueado. |

## Browser · Filter lists

| Opção | Seção | Notas |
|---|---|---|
| EasyList | Built in | Bloqueia anúncios na maioria dos sites. Padrão: On. |
| uBlock Origin filters | Built in | Bloqueia mais anúncios e pop-ups que o EasyList deixa passar. Padrão: On. |
| EasyPrivacy | Built in | Bloqueia rastreadores que acompanham você de site em site. Padrão: On. |
| uBlock Origin privacy | Built in | Bloqueia mais rastreadores, incluindo rastreamento adicionado a links. Padrão: On. |
| uBlock Origin badware | Built in | Bloqueia sites conhecidos por golpes e malware. Padrão: On. |
| uBlock Origin unbreak | Built in | Deixa passar o que os sites precisam para as páginas continuarem funcionando. Padrão: On. |
| uBlock Origin quick fixes | Built in | Aplica correções no mesmo dia para sites quebrados pelas outras listas. Padrão: On. |
| Adblock Warning Removal List | Built in | Desliga os avisos de “desative seu bloqueador de anúncios” que alguns sites mostram. Padrão: On. |
| Maglev fixes | Built in | Pega pop-ups de login e banners de "abrir no app" que outras listas deixam passar. Padrão: On. |
| HaGeZi Pro: trackers and telemetry | Built in | Bloqueia servidores de rastreamento, telemetria e anúncios que bloqueadores de DNS pegam. Padrão: Off. Ative se quiser cobertura extra além das listas integradas. |
| StevenBlack hosts | Built in | Adiciona uma grande lista de hosts de endereços de anúncios e malware. Padrão: Off. Ative se quiser cobertura extra além das listas integradas. |
| Malware | Malware | O grupo Malware de listas do uBlock Origin, para sites que espalham golpes, phishing e downloads maliciosos. |
| Multipurpose | Multipurpose | O grupo Multipurpose de listas gerais de hosts que bloqueiam servidores de anúncios e rastreamento. |
| Annoyances | Annoyances | O grupo Annoyances de listas que ocultam avisos de cookies, widgets sociais e sobreposições de pop-ups. |
| Regions | Regions | Mostra as listas por idioma e país, e quantas estão ativadas. |
| Add list address | Built in | Adiciona seus próprios hosts ou lista de filtros a partir de um endereço https. Use para uma lista que um site ou um amigo deu como link. |
| Update now | General | Baixa a versão mais recente de cada lista ativada. Toque quando uma lista parecer desatualizada ou o bloqueio deixar passar algo. |

## Browser · Found files and security

| Opção | Seção | Notas |
|---|---|---|
| Hide small files in Find videos | Found files | Oculta vídeos e áudios abaixo de 1 MB e imagens abaixo de 50 KB na lista de arquivos encontrados. Padrão: On. |
| Name found files after the page | Found files | Nomeia um arquivo encontrado com o nome da página quando o site dá a ele um nome sem sentido. Padrão: On. |
| Show Found button | Found files | Mostra um botão Found sobre as páginas web. Mantenha pressionado e arraste para movê-lo; Found também fica sempre no menu ⋮ da página. Padrão: On. |
| Use https when possible | Security | Tenta o endereço https seguro de uma página antes do http simples. Padrão: On. |

## Browser · General

| Opção | Seção | Notas |
|---|---|---|
| DuckDuckGo | Search engine | O mecanismo padrão: pesquisa com DuckDuckGo quando você digita palavras em vez de um endereço. |
| Add search engine | Search engine | Adiciona seu próprio mecanismo de busca, até oito, com %s onde vão as palavras pesquisadas. Use para um mecanismo como SearXNG ou Kagi que não está na lista. |
| Google | Search engine | Pesquisa com Google quando você digita palavras em vez de um endereço. |
| Bing | Search engine | Pesquisa com Bing quando você digita palavras em vez de um endereço. |
| Brave | Search engine | Pesquisa com Brave quando você digita palavras em vez de um endereço. |
| Open links from other apps | Links from other apps | Torna o Maglev seu navegador padrão para links que outros apps abrem. Padrão: On. Desative para deixar o Android usar outro navegador ou perguntar a cada vez. |
| Desktop site by default | Pages | Pede a versão para computador dos sites por padrão. Padrão: Off. |
| Text size | Text size | Define o tamanho do texto das páginas, de 50% a 200%. Padrão: 100%. Aumente quando o texto for difícil de ler em páginas pequenas. |
| Open links in this group | Tabs | Coloca um link aberto por uma aba no grupo dessa aba. Padrão: Off. Ative se você mantém suas abas em grupos. |
| Dark pages | Pages | Escurece páginas que só têm visual claro enquanto o Maglev está escuro. Padrão: On. |

## Browser · Privacy and site data

| Opção | Seção | Notas |
|---|---|---|
| Clear browsing data | Cookies and site data | Limpa histórico, cookies, dados de sites e páginas em cache, cada um com sua caixa de seleção. Use quando quiser sair de sites ou liberar espaço. |
| Private browsing | History | Não guarda histórico nem abas abertas e limpa cookies e páginas em cache quando você sai do navegador. Padrão: Off. Ative para navegação que você não quer salva. |
| Keep pop-up and ad choices from private tabs | History | Mantém as escolhas de pop-up e anúncios que você faz em abas privadas depois que a navegação privada termina. Padrão: Off. Ative se quiser que essas escolhas continuem. |
| Save history | History | Guarda as páginas que você abre neste celular. Padrão: On. |
| Suggest from history | History | Mostra páginas correspondentes abaixo da barra de endereços enquanto você digita. Padrão: On. |
| Clear history when Maglev closes | History | Limpa o histórico quando o Maglev fecha e de novo quando ele abre da próxima vez. Padrão: Off. |
| Clear history | History | Remove o histórico salvo de um período que você escolher, da última hora até todo o período. |
| Block cookies from other sites | Cookies and site data | Recusa cookies definidos por sites diferentes do que está na barra de endereços. Padrão: On. |
| Ask sites not to sell or share my data | Cookies and site data | Envia o sinal Global Privacy Control, que pede aos sites para não vender nem compartilhar seus dados. Padrão: On. |

## Browser · Sites with their own setting

| Opção | Seção | Notas |
|---|---|---|
| Block automatic redirects | General | Impede este site de levar você a outro por conta própria. Padrão: Off. Ative para um site que fica redirecionando você para algum lugar. |
| Add destination | General | Adiciona um endereço para o qual este site pode redirecionar você, mesmo sozinho. |
| Pop-ups | General | Escolhe os pop-ups deste site: padrão do navegador, sempre permitir ou sempre bloquear. Padrão: Use browser default. |
| Add site | General | Abre as configurações próprias de um site depois que você digita o endereço. Use quando um site precisa de regras próprias de pop-up ou redirecionamento. |
| Search sites | General | Filtra a lista de sites conforme você digita parte de um endereço. |

## Browser · Start page

| Opção | Seção | Notas |
|---|---|---|
| Show often visited sites | On a blank tab | Mostra os sites que você mais abre, a partir do seu histórico, em uma aba em branco. Padrão: On. |
| Show bookmarks | On a blank tab | Mostra seus favoritos como blocos em uma aba em branco. Padrão: On. |

## Debrid services

| Opção | Seção | Notas |
|---|---|---|
| Debrid services | General | Conecta um serviço de debrid pago que baixa torrents nos servidores dele e envia os arquivos por um link direto. O Maglev funciona igual sem um. |
| Use debrid | General | Mostra uma escolha Direct ou Debrid quando você adiciona um torrent. Padrão: Off. |
| TorBox | Services | Abre a janela do TorBox para entrar com um código ou colar uma chave de API, e para desconectar. Um plano Free não pode ser usado por apps, então precisa de um plano pago. |
| AllDebrid | Services | Abre a janela do AllDebrid para entrar com um PIN ou colar uma chave de API, e para desconectar. É experimental e precisa de um plano pago. |
| Real-Debrid | Services | Abre a janela do Real-Debrid para entrar com um código ou colar um token de API, e para desconectar. É experimental e precisa de um plano pago. |
| Offcloud | Services | Abre a janela do Offcloud para colar uma chave de API e desconectar. É experimental e precisa de um plano pago. |
| Default for new torrents | Adding torrents | Define com o que Add torrent começa, Direct ou um serviço conectado. Padrão: Direct. |
| If the service doesn't have it | Adding torrents | Escolhe o que acontece quando o serviço não tem um torrent em cache: perguntar, buscar lá ou baixar diretamente. Padrão: Ask. |
| Remove from the service after download | Adding torrents | Remove o torrent da sua conta de debrid quando os arquivos estão no celular, o que libera espaço. Padrão: On. |

## Languages

| Opção | Seção | Notas |
|---|---|---|
| Your languages | Your languages | Os idiomas que o Maglev tenta, do primeiro ao último, com setas para reordenar e um botão de fechar para remover cada um. Padrão: vazio, seguindo o celular. |
| All languages | All languages | Pesquisa todos os idiomas e toque em um para adicioná-lo à sua lista. |

## Licenses

| Opção | Seção | Notas |
|---|---|---|
| Read the license | General | Abre o texto completo da GNU General Public License v3.0, a licença que o Maglev usa, no GitHub. |
| Built with | General | Os projetos de código aberto com que o Maglev é construído, cada um com sua licença; toque em um para abrir a página dele. |

## Network

| Opção | Seção | Notas |
|---|---|---|
| Wi-Fi only | General | Pausa downloads enquanto você está em dados móveis. Padrão: Off. |
| Share on mobile data | General | Permite que torrents concluídos continuem enviando em dados móveis; desativado, o compartilhamento espera pelo Wi-Fi. Padrão: Off. |
| Only download over a VPN | General | Pausa downloads enquanto nenhuma VPN está conectada. Padrão: Off. |
| Advanced | General | Abre as configurações avançadas de rede para porta, busca de peers, proxy, criptografia e lista de bloqueio de IP. |

## Notifications

| Opção | Seção | Notas |
|---|---|---|
| Finished-download alerts | General | Abre as configurações do Android para alertas de download concluído, onde você escolhe som e banners. |
| Live progress in status bar | General | Mostra o progresso do download no topo da tela no Android 16 e posterior. A linha abre as configurações de live update do Android para o Maglev. |
| How downloads look in notifications | General | Escolhe se os downloads compartilham uma notificação resumida ou ganham uma cada, até cinco. Padrão: One summary. |
| Own notification for big downloads | General | Dá aos downloads acima de 1 GB uma notificação própria enquanto o resumo é usado. Padrão: Off. Só aparece quando os downloads usam um resumo. |

## OpenSubtitles

| Opção | Seção | Notas |
|---|---|---|
| Use OpenSubtitles | General | Pesquisa no OpenSubtitles por impressão digital do arquivo e título. Padrão: Off até você adicionar uma chave de API. |
| Use for automatic subtitles | Today's allowance | Permite que as buscas automáticas de legendas para vídeos novos usem seus downloads do OpenSubtitles, até o seu limite diário. Padrão: Off. |

## Power

| Opção | Seção | Notas |
|---|---|---|
| Charging only | General | Baixa só enquanto o celular está conectado à tomada. Padrão: Off. |
| Pause below | General | Pausa downloads quando a bateria cai abaixo deste nível. Padrão: 20%. Defina Off para deixar downloads rodarem em qualquer nível de bateria. |

## Release notes

| Opção | Seção | Notas |
|---|---|---|
| Release notes | General | As notas de versão da versão instalada, um cartão por título. Abra depois de uma atualização para ver o que mudou. |

## Scheduling

| Opção | Seção | Notas |
|---|---|---|
| Use a schedule | General | Ativa o agendamento, para suas regras pausarem ou diminuírem downloads em horários definidos. Padrão: Off. A linha abaixo mostra a regra ativa ou quando a próxima mudança acontece. |
| Only download at night | General | Adiciona uma regra que pausa downloads das 07:00 às 01:00, então eles só rodam entre 01:00 e 07:00. O botão desaparece quando essa regra existe. |
| Add rule | Rules | Abre uma regra nova, em que você escolhe os dias, os horários e se ela pausa downloads ou limita a velocidade deles. A janela abre em Pause de 09:00 a 17:00 em todos os dias; mude qualquer coisa antes de salvar. |

## Search sources

| Opção | Seção | Notas |
|---|---|---|
| Show adult sources | What sources to show | Lista fontes adultas em Off para você ativá-las; desativar o interruptor desliga todas e remove a categoria Adult. Padrão: Off. |
| Include adult results in All | What sources to show | Com fontes adultas ativadas, também mistura os resultados delas em All; desativado, mantém só no chip Adult. Padrão: Off. |
| Warn about risky sources | What sources to show | Marca resultados de fontes conhecidas por uploads falsos ou prejudiciais. Padrão: On. |
| Clear robot-check passes | What sources to show | Esquece as verificações de robô salvas para cada site, para você ser perguntado de novo. Só aparece depois que você passa em uma. |
| Wait for slow sources | How search behaves | Quanto tempo o Maglev espera por uma fonte lenta antes de desistir dela naquela busca. Padrão: 8 s. |
| Results per source | How search behaves | O máximo de resultados pegos de cada fonte em uma busca. Padrão: 50. |
| Trusted uploaders only | How search behaves | Oculta uploads comuns do Pirate Bay. Padrão: On. |
| Hide dead torrents | How search behaves | Deixa de fora resultados que ninguém está compartilhando. Padrão: On. |
| Show sources for | Show sources for | Filtra as listas On e Off para as fontes de um tipo de conteúdo, como Movies ou TV. Padrão: All. |
| Result name lines | Results | Quantas linhas um nome longo de resultado pode usar em Search; Full name mostra tudo. Padrão: 2 linhas. |
| Connect Jackett or Prowlarr | Your own indexer | Adiciona um servidor Jackett ou Prowlarr que você já roda como fonte Torznab, para pesquisar os trackers que ele suporta, incluindo os privados. |

## Settings

| Opção | Seção | Notas |
|---|---|---|
| Stop Maglev | General | Para todos os downloads e fecha o Maglev depois que você confirma. Os downloads continuam parados até você abrir o Maglev de novo. |

## Sites that use your account

| Opção | Seção | Notas |
|---|---|---|
| Add a site | General | Adiciona um site cujo login o Maglev pode usar nos downloads; digite um endereço como youtube.com. |
| Use a cookies file | General | Expande a importação de arquivo de cookies: exporte cookies.txt em um computador, envie para o celular e importe aqui para sites que não deixam entrar pelo navegador do Maglev. O arquivo fica criptografado neste celular e nunca é incluído em backup. |

## Speed and sharing

| Opção | Seção | Notas |
|---|---|---|
| Boost mode | Boost | Usa Wi-Fi e dados móveis juntos para acelerar downloads. Padrão: Off. Gasta mais bateria e dados móveis, e para no seu limite, em roaming ou enquanto uma VPN está ativa. |
| Mobile data limit | Boost mode | Define quanto de dados móveis o Boost mode pode usar antes de parar. Padrão: 1 GB. Escolha entre 50 MB e 1 TB, ou desligue o limite para No limit. |
| Count data used | Boost mode | Escolhe se o limite de dados móveis conta por dia ou por mês. Padrão: Per day. Só aparece quando há um limite definido. |
| Month starts on | Boost mode | Define o dia do mês em que seu plano renova, para a contagem mensal zerar nesse dia. Padrão: 1. Só aparece quando o limite conta por mês. |
| Only while charging | Boost mode | Pausa o Boost mode enquanto o celular não está carregando. Padrão: Off. |
| Download limit | Speed | Limita a velocidade de download, ou a deixa em No limit. Padrão: No limit. |
| Upload limit | Speed | Limita a velocidade de upload usada no compartilhamento, ou a deixa em No limit. Padrão: No limit. |
| Connections per torrent | Speed | Define quantas conexões de peers um torrent pode usar. Padrão: 60. Digite um número inteiro de 10 a 500. |
| Active downloads | Queue | Define quantos torrents baixam ao mesmo tempo; os extras esperam na fila. Padrão: 3. Digite um número de 1 a 100. |
| Stop a stuck torrent after | Queue | Para um torrent que não encontra ninguém depois deste tempo e libera a vaga dele na fila. Padrão: 10 min. Escolha Never para esperar sem limite de tempo. |
| Sharing at once | Queue | Define quantos torrents concluídos compartilham ao mesmo tempo. Padrão: 3. Digite um número de 1 a 100. |
| Stop when done | Queue | Para um torrent concluído em vez de compartilhá-lo. Padrão: Off. Os dois limites abaixo ainda valem para torrents configurados para continuar compartilhando nas próprias opções deles. |
| Share until I have uploaded this many times the size | Queue | Para o compartilhamento depois que você enviou esta quantidade de vezes o tamanho do torrent. Padrão: ×1.5. Unlimited desliga o limite de proporção, e 1 significa uma cópia completa. |
| Share for at most | Queue | Para o compartilhamento de um torrent depois deste tempo. Padrão: 6 hours. Unlimited desliga o limite de tempo. |

## Stats

| Opção | Seção | Notas |
|---|---|---|
| Stats | App | Abre Stats: o que você baixou por semana, mês, ano ou todo o período, em Overview, Cargo, Saved, Speed, Blocker e Records. |
| Forget Stats history | App | Remove cada download, dia e mês registrados de Stats; seus arquivos baixados ficam. Não pode ser desfeito. |
| Year in review | App | O cartão Year in review, oferecido de 1º de dezembro a 31 de janeiro, em que você escolhe o que ele mostra e o compartilha. Precisa de pelo menos um download concluído naquele ano. |
| Share year card | App | Compartilha o cartão do ano como imagem pela folha de compartilhamento do Android, depois que você escolhe o que ele mostra. |
| Keep stats | App | Continua contando downloads novos em Stats neste celular; desativado, para de contar, e o que está guardado permanece até você esquecer. Padrão: On. |

## Storage

| Opção | Seção | Notas |
|---|---|---|
| Download folder | General | Mostra onde os downloads concluídos são salvos. Padrão: Download/Maglev. |
| Change folder | General | Abre o seletor de pastas do Android para escolher outra pasta de downloads. Downloads novos vão para lá; arquivos já salvos ficam onde estão. |
| Use default folder | General | Volta para a pasta de downloads padrão. Só aparece quando você escolheu uma pasta personalizada. |
| Sort by type | General | Coloca downloads novos em uma pasta do tipo deles, como Videos ou Music. Padrão: On. |
| Type folders | Type folders | Permite renomear a pasta em que cada tipo salva: Videos, Music, Documents, Archives, Apps, Images e Other. As linhas ficam desativadas enquanto Sort by type está desligado. |
| Saved folders | General | As pastas que você escolheu para um download, mantidas prontas no cartão Save to. Remover uma deixa os arquivos dela onde estão. Para escolher uma de novo ou limpar a lista. |
| Hide from gallery | General | Mantém os downloads do Maglev fora dos apps de Fotos e vídeos do celular. Padrão: Off. |

## Storage · Saved folders

| Opção | Seção | Notas |
|---|---|---|
| Clear all | General | Esvazia a lista de pastas salvas depois que você confirma. Seus arquivos ficam onde estão. |

## Subtitle sources

| Opção | Seção | Notas |
|---|---|---|
| Subtitle sources | General | Cada fonte de legendas com seu interruptor, os idiomas que ela encontra e uma nota quando o Maglev a desativou. |

## Subtitles

| Opção | Seção | Notas |
|---|---|---|
| Subtitles | General | Mostra Find subtitles nos vídeos; desativado, esmaece todas as opções abaixo e para as buscas. Padrão: On. |
| Get subtitles for new videos | General | Busca legendas para vídeos novos nos seus idiomas enquanto o Maglev está aberto; ativar pergunta primeiro, porque nomes de vídeos vão para suas fontes. Padrão: Off. |
| Languages | Looking for | Os idiomas que o Maglev procura, em ordem, na tela Languages. Padrão: vazio, seguindo o celular. |
| Hearing impaired | Looking for | Escolhe o que fazer com legendas que descrevem sons: mostrá-las ao lado das outras, preferi-las ou evitá-las. Padrão: Show both. |
| Subtitle sources | Where from | Abre a lista de fontes de legendas, onde cada uma pode ser ativada ou desativada. |
| OpenSubtitles | Where from | Abre o OpenSubtitles, onde você adiciona uma chave de API e pode entrar para aumentar seu limite diário de downloads. |
| Subtitle privacy | General | Uma nota de que uma busca de legendas envia o nome do arquivo do vídeo e uma impressão digital do arquivo para as fontes que você usa, e nada é enviado antes de você tocar em Find subtitles. |

## Tips

| Opção | Seção | Notas |
|---|---|---|
| Tips | App | Abre o baralho de Tips: cartões curtos de instruções por tema, um por vez, e lembra onde você parou. |

## Updates

| Opção | Seção | Notas |
|---|---|---|
| App version | App | Mostra a versão do Maglev neste celular, com um selo Update available quando uma mais nova é conhecida. |
| Check for updates | App | Verifica no GitHub se há uma versão mais nova agora e mostra o resultado abaixo da linha. Use quando não quiser esperar a verificação diária. |
| When an update is found | App | Escolhe o que acontece quando uma versão nova é encontrada: avisar você, baixá-la no Wi-Fi e perguntar, ou instalá-la automaticamente. Padrão: Download on Wi-Fi, then ask. |
| Check for updates another way | App | Verifica a lista de lançamentos do GitHub diretamente quando a verificação normal assinada falha. Use só se a verificação habitual falhar; o Maglev pergunta primeiro e não lembra nada do que encontra. |
| Check automatically | App | Pergunta ao GitHub pela versão mais recente uma vez por dia. Padrão: On. |
| Update lists automatically | Lists | Atualiza as listas de filtros, as fontes de busca e os trackers uma vez por dia. Padrão: On. |
| Filter lists | Lists | Mostra quando a lista de filtros de anúncios e rastreadores foi atualizada por último, com um botão Check now. Toque em Check now se anúncios passarem ou uma página parecer quebrada. |
| Search sources and trackers | Lists | Mostra quando as fontes de busca e a lista de trackers foram atualizadas por último, com um botão Check now. Toque em Check now se buscas não encontrarem fontes ou um torrent não encontrar peers. |
| Show new features after updates | App | Mostra um cartão curto sobre um recurso novo depois de uma atualização. Padrão: On. |

## Video sites

| Opção | Seção | Notas |
|---|---|---|
| Update automatically | Video support | Atualiza o leitor de sites de vídeo em segundo plano uma vez por dia no Wi-Fi. Padrão: On. Alguns sites param de funcionar quando o leitor fica velho. |
| Update on mobile data | Video support | Permite que a atualização diária do leitor use dados móveis além do Wi-Fi. Padrão: Off. Deixe desativado para manter as atualizações no Wi-Fi. |
| Video reader | Video support | Mostra a versão do leitor e a última verificação, com Check now para atualizá-lo. A linha abaixo diz por que a última verificação não atualizou. |
| When you share a link | General | Escolhe o que compartilhar um link de vídeo faz: mostrar o cartão ou baixar na hora. Padrão: Show the card. Com Ask each time na qualidade de vídeo, links de vídeo ainda abrem o cartão. |
| Save as | General | Escolhe se links de vídeo salvam como Video ou Audio. Padrão: Video. Links de sites de música sempre começam em Audio. |
| Audio quality | General | Define o maior bitrate de áudio que o Maglev pega; Best e Smallest ficam nas pontas. Padrão: Best. |
| Audio format | General | Define como os áudios salvos são escritos: Best quality, Original, Opus, M4A ou MP3. Padrão: Best quality. |
| MP3 bitrate | General | Define o bitrate dos salvamentos em MP3, ou Variable para se adaptar ao som. Padrão: Variable. Só aparece quando o formato de áudio é MP3. |
| Lyrics | General | Salva a letra da música ao lado do arquivo de áudio e dentro dele quando elas podem ser encontradas. Padrão: On. Quando o site não tem, o nome da música, artista, álbum e duração vão para o LRCLIB, nunca para vídeos privados. |
| Video quality | General | Define a maior altura de vídeo que o Maglev pega, ou Ask each time. Padrão: 1080p. O Maglev pega essa altura ou a mais próxima abaixo dela; versões HDR nunca são escolhidas para você. |
| Sound language | General | Escolhe a faixa de som de vídeos com mais de uma: Original ou o idioma do seu celular. Padrão: Original. Se não houver faixa no seu idioma, você recebe a original. |
| Save extras in the video | General | Coloca título, canal, data, capa, capítulos e as legendas escolhidas dentro dos vídeos salvos. Padrão: On. As legendas também continuam salvas como arquivo próprio. |
| Playlists get their own folder | General | Salva uma playlist ou álbum em uma pasta com o nome dele. Padrão: On. |
| Number files in playlist order | General | Começa cada arquivo com sua posição na playlist, como 01 - Title. Padrão: On. |
| Sites that use your account | General | Abre os sites em que você entrou, para o Maglev usar sua conta em vídeos que precisam dela. |
| Video sites | General | Os padrões para links de sites de vídeo e música, do compartilhamento e qualidade a playlists e ao leitor. |

## Watches

| Opção | Seção | Notas |
|---|---|---|
| Download from risky sources | General | Permite que a notificação de um watch ofereça Download para uma cópia nova que só fontes arriscadas listam. Desativado, abre Search em vez disso, onde a cópia traz seu aviso, e o interruptor fica desativado a menos que Warn about risky sources esteja ativado. |
| Use mobile data | General | Permite que este watch verifique em dados móveis; desativado significa só Wi-Fi. Padrão: Off. |
| Check every | General | Com que frequência este watch é verificado em busca de cópias novas do título. Padrão: 6 hours. |
| Watches | General | Seus watches, cada um com seus filtros, última verificação e última cópia nova, além de Pause e Delete. Pesquise um título e toque em Watch para adicionar um. |
