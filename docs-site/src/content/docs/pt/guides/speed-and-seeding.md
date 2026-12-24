---
title: "Velocidade, fila e compartilhamento"
description: "Defina limites de velocidade, conexões por torrent, downloads simultâneos e regras para quando os torrents param de compartilhar no Maglev."
sidebar:
  order: 15
---

<div class="maglev-tldr">
  <strong>Resposta rápida:</strong> <strong>Settings → Speed and sharing</strong> define limites de velocidade, quantas transferências rodam ao mesmo tempo e quando um torrent para de compartilhar.
</div>

A velocidade de torrents e links é limitada pela sua conexão, pelas pessoas que compartilham o arquivo e pelas configurações do próprio Maglev. As configurações para isso ficam em **Settings → Speed and sharing** e **Settings → Network**.

## Velocidade

- **Download limit** e **Upload limit** limitam a rapidez máxima do Maglev. Escolha um número ou **Unlimited**.
- **Connections per torrent** é a quantos peers um torrent pode se conectar. Mais conexões podem ajudar em um torrent movimentado e gastam mais bateria.

Um limite de velocidade vale para tudo. Para um download de link, você também pode definir um limite na janela dele.

## Fila

- **Active downloads** é quantos torrents rodam ao mesmo tempo. Os extras esperam na fila.
- **Sharing at once** é quantos torrents concluídos podem compartilhar ao mesmo tempo.
- **Give up on a stuck torrent after** libera a vaga de um torrent que não encontra ninguém. Ele mostra "No one is sharing this yet" com **Keep trying**.
- **Stop when done** para um torrent concluído em vez de compartilhá-lo.
- **Share until I have uploaded N× the size** e **Share for at most** param o compartilhamento em uma proporção ou um tempo que você escolher.

O menu ⋮ do próprio torrent pode substituir essas regras para aquele torrent.

## Seeding e dados móveis

Seeding é enviar as partes que você já tem para outras pessoas. Isso usa seu upload e, nos dados móveis, seu plano de dados. **Share on mobile data** em **Settings → Network** decide se isso é permitido. **Wi-Fi only** e **Only download over a VPN** também seguram transferências; os cartões delas dizem qual regra as está segurando e oferecem **Resume anyway**.

## Peers, trackers e portas

- **Peers** são outras pessoas que têm o arquivo. **Seeders** têm o arquivo completo.
- **Trackers** ajudam os peers a se encontrarem. **DHT** e **Local peer discovery** os encontram sem um tracker.
- **Incoming port**, **UPnP**, criptografia e a lista de bloqueio de IP ficam em **Settings → Network → Advanced**. Mudá-los pede que você reinicie o downloader.

## Deixar mais rápido

1. Poucos seeders: abra o torrent e confira os peers e trackers dele.
2. Uma regra de pausa: procure um cartão que diga por que a transferência está retida.
3. Um limite de velocidade, ou downloads ativos demais.
4. Condições de Wi-Fi ou VPN, ou uma conexão fraca.
5. A própria fonte está lenta. Tente outro resultado.
