---
title: "Backup e restauração de configurações"
description: "Exporte suas configurações, favoritos, pastas salvas, feeds e listas de fontes do Maglev em um arquivo de backup e escolha o que restaurar em um celular novo."
sidebar:
  order: 26
---

<div class="maglev-tldr">
  <strong>Resposta rápida:</strong> <strong>Settings → Backup and restore → Export backup</strong> salva sua configuração em um arquivo. Em Restore, você escolhe o que trazer de volta.
</div>

Um backup é um arquivo com a sua configuração do Maglev, para um celular novo não começar do zero.

## Fazer um backup

1. Abra **Settings → Backup and restore**.
2. Toque em **Export backup**.
3. Escolha onde salvar o arquivo.

**Include stats** adiciona seu histórico de downloads ao arquivo. As estatísticas incluem os nomes do que você baixou e os sites de onde veio, então deixe desativado se você não quiser compartilhar esse arquivo.

A tela lembra quando você fez o último ("Last backup 2 d ago") e mostra "No backup yet" até você fazer um.

## Restaurar um backup

1. Toque em **Restore from backup** e escolha o arquivo.
2. O Maglev mostra o que o arquivo contém e quanto de cada parte.
3. Em **What to restore**, desative o que você não quiser: **Settings**, **Search sources**, **Feeds, rules and watched titles**, **Schedule**, **Assistant**, **Torrents**, **Downloads** e **Stats**, se o arquivo tiver.
4. Toque em **Restore**.

Restaurar configurações substitui as configurações deste celular, então o Maglev pergunta **Replace your settings?** primeiro. Os favoritos são adicionados aos seus em vez de substituídos. Torrents e downloads são adicionados pausados, e como os arquivos em si não estão no backup, o Maglev verifica a pasta salva primeiro.

## O que fica no seu celular

Um backup guarda sua configuração, não seus segredos. Senhas, chaves de API e tokens ficam no celular. Arquivos baixados, histórico de navegação, histórico de conversas e o log de falhas também ficam lá.

Isso também significa que uma conexão restaurada de debrid, assistente ou OpenSubtitles precisa da chave de novo.

## Mudar para um celular novo

1. No celular antigo, exporte um backup.
2. Copie o arquivo para o celular novo.
3. Instale o Maglev lá e passe pelos primeiros passos.
4. Restaure o backup e escolha o que quiser.
5. Digite de novo as chaves de API e defina sua pasta de downloads outra vez, se for um aparelho diferente.
