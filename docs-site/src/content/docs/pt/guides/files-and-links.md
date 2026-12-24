---
title: "Arquivos, links e lotes"
description: "Baixe arquivos HTTP diretos, renove links expirados, salve links de nuvem e enfileire vários downloads com pausa, retomada e repetição no Maglev."
sidebar:
  order: 5
---

<div class="maglev-tldr">
  <strong>Resposta rápida:</strong> Cole um link direto de arquivo, ou um link público de compartilhamento do Google Drive, OneDrive, SharePoint ou MediaFire, e o Maglev o baixa em partes com pausa, retomada e repetição.
</div>

O Maglev lida com links comuns de arquivos junto com páginas de vídeo e torrents. Quando você cola ou toca em um link direto de download, o Maglev o baixa em várias partes se o servidor suportar retomada, e pausa ou tenta de novo automaticamente se sua conexão cair.

## Partes

**Parts** é quantos pedaços o Maglev baixa ao mesmo tempo para um link. Ela aparece na tela de adicionar de um link de arquivo, e começa no seu padrão de **Settings → Adding and finishing → Parts per download**. Toque em **Change** para escolher outro número só neste download; seu padrão continua igual.

Alguns downloads mostram uma parte e a linha diz por quê: **size unknown**, **small file** ou **this server can't be split safely**. O Maglev escolhe uma parte nesses casos de propósito, porque dividir poderia gerar um arquivo corrompido.

## Links expirados ou quebrados

Links temporários de download (comuns em hospedagens de arquivos e nuvens) expiram depois de um tempo. Quando um download pausa com uma mensagem de link expirado, abra a tela de detalhes da transferência:

- Toque em **Update link** para colar um link novo e manter o progresso já baixado.
- Toque em **Start over** se o arquivo no servidor mudou e precisa de um download limpo.

## Links de compartilhamento na nuvem

O Maglev reconhece links públicos de compartilhamento do **Google Drive**, **OneDrive**, **SharePoint** e **MediaFire**. Eles baixam diretamente. Para um arquivo privado, um link que exige login ou um compartilhamento limitado por requisições, abra o link no navegador e baixe por lá.

## Adicionar muitos links de uma vez

Transfers → + lê uma lista colada ou um arquivo `.txt`, deixa você marcar o que quiser em uma tela de revisão e adiciona tudo de uma vez. O passo a passo completo está em [Adicionar muitos links de uma vez](/maglev/docs/guides/multiple-links).

Para mais erros de links diretos, veja [Mensagens de erro de links e arquivos](/maglev/docs/errors/links-and-files).
