---
title: "Assistir enquanto baixa"
description: "Transmita e assista ou ouça um vídeo de um torrent ativo antes de o download terminar, usando um player de vídeo ou áudio instalado como o VLC."
sidebar:
  order: 11
---

O vídeo ou o áudio de um torrent pode tocar antes de o arquivo inteiro chegar.

1. Abra o torrent em **Transfers**.
2. Toque em **Play**.

O Maglev escolhe o maior vídeo entre os arquivos incluídos, ou o maior arquivo de áudio se o torrent não tiver vídeo. Um arquivo concluído abre no seu player. Um arquivo que ainda está baixando é transmitido, desde que o tipo de arquivo permita streaming e as partes necessárias até o momento já estejam lá.

## O que Play faz em cada caso

- **Pausado por você**: o Maglev retoma o torrent para que ele possa tocar, e avisa **Resumed so it can play**.
- **Retido por uma regra** (Wi-Fi only, VPN only, bateria, agendamento): **Resume the download first.** O botão de play não ignora uma regra. Use **Resume anyway** no cartão se quiser.
- **Armazenamento do celular cheio**: o Maglev avisa **Phone storage is full. Free up space to keep downloading.** O Play espera até você liberar espaço.
- **Nenhum arquivo reproduzível incluído**: o Maglev avisa **There's nothing to play in this torrent yet.** Inclua um arquivo de vídeo ou áudio na lista de arquivos do torrent.

Em um torrent concluído, tocar nele em Transfers abre seus arquivos na hora, então você pode reproduzir ou abrir qualquer um deles.

O Play transmite a partir das partes no seu celular e dos peers, então pode pausar se a conexão cair. Ele não recodifica nada.
