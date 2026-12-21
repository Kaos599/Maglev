---
title: "Perguntas frequentes sobre torrents e links magnet"
description: "Respostas sobre a legalidade de torrents, privacidade, semeadura, peers, trackers, limites de velocidade e por que um torrent ou magnet pode travar no Maglev."
sidebar:
  order: 4
---

## Baixar torrents é legal?

Depende do conteúdo e da lei do seu país. Compartilhar um arquivo via BitTorrent é legal em muitos lugares quando você tem o direito de compartilhá-lo, e ilegal quando o conteúdo tem direitos autorais e você não tem permissão. O Maglev não hospeda, armazena nem compartilha conteúdo: é um cliente de torrent no seu celular, e você decide o que adicionar. Se tiver dúvida sobre um arquivo, consulte as regras que se aplicam onde você está.

## Quem pode ver meu endereço IP?

Como em qualquer cliente de torrent, os peers a que você se conecta, os trackers e a rede DHT podem ver seu endereço IP e qual torrent você está baixando ou compartilhando. Se não quiser isso, use uma VPN: **Settings → Network → Only download over a VPN** pausa os downloads enquanto nenhuma VPN estiver conectada. Com um serviço de debrid ativado em **Settings → Debrid services**, o serviço baixa o torrent por você, então os peers veem o endereço dele, enquanto o serviço vê o torrent e sua conta.

## O Maglev faz upload?

Sim. Um torrent em execução troca partes com peers, e um torrent concluído continua compartilhando (semeadura) por padrão. O Maglev compartilha apenas os arquivos do torrent, e nada mais no seu celular. Para parar, ative **Stop when done** em **Settings → Speed and sharing** ou no menu ⋮ do torrent, ou defina **Share until I have uploaded N× the size** ou **Share for at most**. **Share on mobile data** fica desativado por padrão, então o compartilhamento espera o Wi-Fi nos dados móveis.

## O que são peers, seeders e trackers?

**Peers** são outras pessoas compartilhando ou baixando o mesmo torrent. Um **seeder** tem o arquivo completo. Um **tracker** é um servidor que ajuda os peers a se encontrarem, e **DHT** ou **Local peer discovery** podem encontrar peers sem um. A aba **Peers & Trackers** do torrent mostra a quem você está conectado, e você pode adicionar um tracker ali. Um torrent sem seeders não tem ninguém que possa enviar o arquivo completo.

## Por que um torrent nunca começa?

Um torrent precisa de alguém compartilhando. Sem seeders ou peers, ele espera, e um link magnet mostra **No one has sent the file list yet** após dois minutos.

- Uma regra pode segurá-lo: **Wi-Fi only**, **Only download over a VPN**, bateria, carregamento ou uma programação. O cartão tem **Resume anyway**.
- Ele pode estar na fila: **Active downloads** define quantos rodam de uma vez.
- **Settings → Network → Advanced** tem **DHT**, **UPnP** e a **Incoming port**.

[Mensagens de erro de torrent](/maglev/docs/errors/torrents#metadata-timeout) cobre esses casos.

## O Maglev limita a velocidade?

O Maglev começa sem limite de velocidade. Em **Settings → Speed and sharing** você pode definir **Download limit** e **Upload limit** (de 0,1 a 1000 MB/s, ou **No limit**), **Connections per torrent**, **Active downloads** e **Sharing at once**. O menu ⋮ de um torrent tem seu próprio **Speed limit**, e uma regra de programação pode pausar ou limitar a velocidade em horários definidos. Se as velocidades continuarem baixas sem limite definido, a causa comum são poucos seeders ou uma conexão fraca. Veja [Velocidade, fila e compartilhamento](/maglev/docs/guides/speed-and-seeding).

## Posso usar um link magnet sem um arquivo .torrent?

Sim. Um link magnet diz ao Maglev qual torrent encontrar, e o Maglev obtém a lista de arquivos dos peers antes de você escolher os arquivos. Cole-o em **Transfers → +**, ou toque ou compartilhe-o, e escolha os arquivos quando aparecerem. Se nenhum peer responder a tempo, o Maglev oferece adicioná-lo mesmo assim e continuar procurando, ou você pode tentar o arquivo `.torrent` do site. Você não precisa de um arquivo `.torrent` para começar.
