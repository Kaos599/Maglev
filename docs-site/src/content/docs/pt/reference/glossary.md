---
title: "Glossário de termos do Maglev"
description: "Explicações em linguagem simples para palavras usadas no Maglev e na sua documentação, incluindo links magnet, seeders, peers, streams HLS, SAF e debrid."
sidebar:
  order: 2
---

Significados curtos e simples para termos que você pode ver no Maglev.

## Downloads e transferências

- **Transfer:** Qualquer download ou torrent mostrado na aba Transfers.
- **Download:** Um arquivo salvo a partir de um link: um vídeo, música, foto, documento ou instalador.
- **Torrent:** Um arquivo compartilhado diretamente entre pessoas em vez de vir de um servidor.
- **Magnet link:** Um link curto que começa com `magnet:` e diz ao Maglev qual torrent procurar.
- **Stream:** Vídeo enviado em pequenos pedaços, como HLS ou DASH. O Maglev salva os pedaços como um único arquivo.
- **Boost:** Um modo que usa Wi-Fi e dados móveis juntos para um download, com um limite diário de dados móveis.

## Compartilhamento e peers

- **Peers:** Outras pessoas que estão compartilhando ou baixando o mesmo torrent.
- **Seeder:** Um peer com o arquivo completo. Um torrent sem seeders pode esperar para sempre.
- **Seeding (sharing):** Enviar pedaços de um torrent concluído para que outras pessoas possam baixá-lo. **Stop when done** desativa isso.
- **Tracker:** Um servidor que ajuda os peers a se encontrarem para um torrent.
- **DHT:** Uma forma de torrents encontrarem peers sem um servidor tracker.

## Vídeo

- **Video support (yt-dlp):** O leitor integrado que transforma links públicos de páginas de vídeo e áudio em arquivos para baixar. O Maglev o atualiza automaticamente no Wi-Fi.
- **DRM (protected video):** Travas digitais que serviços de streaming usam para proteger vídeos. O Maglev as respeita.

## Arquivos e armazenamento

- **FAT32:** Um formato antigo de cartão SD que não consegue salvar nenhum arquivo único maior que 4 GB.
- **SAF folder:** Uma pasta que você escolheu com o seletor do Android. O Maglev pode copiar cada arquivo concluído para ela.

## Serviços e navegador

- **Debrid:** Um serviço pago opcional na nuvem que baixa um torrent para você e entrega ao Maglev um link de download direto.
- **Filter list:** Uma lista de regras que o navegador do Maglev usa para bloquear anúncios, rastreadores e pop-ups.
- **Watch:** Uma busca salva que o Maglev verifica de novo segundo um agendamento.
- **Feed:** Um endereço RSS ou Atom que o Maglev acompanha para adicionar itens novos por regra.
- **Jackett / Prowlarr:** Seu próprio indexador, que o Maglev pode pesquisar ao lado das fontes públicas.
