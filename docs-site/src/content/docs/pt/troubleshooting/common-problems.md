---
title: "Problemas comuns do Maglev e como resolver"
description: "Respostas rápidas para os problemas comuns do Maglev: torrents travados, arquivos sumidos, velocidades baixas, links de vídeo que falham e downloads pausados."
sidebar:
  order: 2
---

## Download travado em Waiting

Uma regra provavelmente o está segurando. Verifique se você está nos dados móveis com **Wi-Fi only** ativado, sem VPN quando **Only download over a VPN** está ativo, abaixo do limite de bateria ou fora da sua programação. Confira **Settings → Network**, **Power** e **Scheduling**.

## Para quando a tela desliga

O Android ou o fabricante do seu celular pode estar colocando o Maglev para dormir em segundo plano. Veja [Downloads param em segundo plano](/maglev/docs/troubleshooting/background).

## Torrent nunca começa ou não tem peers

Um link magnet precisa de pelo menos um peer conectado para buscar a lista de arquivos. Espere alguns minutos, confira sua VPN e as configurações de rede, e confirme que outros torrents funcionam. Veja [Mensagens de erro de torrent](/maglev/docs/errors/torrents#metadata-timeout).

## O vídeo pede para entrar

Alguns sites escondem publicações públicas ou privadas atrás de uma verificação de conta. Abra **Settings → Video sites → Sites that use your account** para entrar pelo navegador do Maglev. Abas privadas não usam os cookies da conta. Veja [Mensagens de erro de sites de vídeo](/maglev/docs/errors/video-sites#site-needs-login).

## Salvo na pasta errada ou não encontro o arquivo

Por padrão, o Maglev salva em `Download/Maglev`. Confira a pasta de downloads em **Settings → Storage** e se **Sort by type** está ativado. Veja [Onde os arquivos vão](/maglev/docs/guides/storage-and-folders).

## O app fecha ao abrir em um celular antigo

Correções para o Android 7 mais antigo chegaram em versões recentes. Instale o APK da versão mais recente para a arquitetura do seu celular (`armeabi-v7a` para celulares 32-bit mais antigos, `arm64-v8a` para a maioria dos celulares modernos). Veja [Instalar o Maglev](/maglev/docs/start/install).

## Compartilhar com o Maglev não faz nada

Tente copiar o link e abrir **Transfers**; o Maglev oferece o link copiado em uma barra no topo. Se um app específico compartilha um formato de link quebrado, reporte com **Settings → About → Report a bug**.
