---
title: "Feeds e download automático"
description: "Assine feeds RSS no Maglev para Android, filtre itens com regras de título e enfileire automaticamente episódios ou lançamentos correspondentes quando aparecerem."
sidebar:
  order: 14
---

**Feeds** acompanha endereços RSS ou Atom, como o feed de lançamentos de uma série, e adiciona o que corresponde às suas regras. Ele continua funcionando depois que você fecha o app.

## Configurar um feed

1. Ative a aba **Feeds** em **Settings → Appearance → Tabs** se ela estiver oculta.
2. Abra **Settings → Auto-download** e adicione um endereço de feed.
3. Adicione uma regra: uma regra corresponde a palavras como o nome de uma série ou uma resolução.
4. Escolha o intervalo em **Check every** e se o Maglev baixa itens novos automaticamente.
5. Toque em **Check now** para fazer uma verificação imediata.

A aba **Feeds** lista cada feed com seu status, e **Open Feeds** leva você até ela a partir de Settings.

## As regras decidem o que é adicionado

Uma regra tem palavras de correspondência. Um item que corresponde a todas as regras é adicionado como qualquer outro torrent; um item que não corresponde a nenhuma é listado, mas não adicionado. Use uma regra para o nome da série e outra para a qualidade, se quiser só 1080p.

**Skip episodes I already have** impede que o mesmo número de episódio seja adicionado duas vezes. Uma série identificada só por um ano, como `1923`, mantém esse nome.

## O que entra em um backup

Os endereços dos feeds, suas regras e a lista de itens já vistos são salvos em **Feeds, rules and watched titles** quando você exporta um backup. Veja [Backup e restauração](/maglev/docs/guides/backup-and-restore).

## Se um feed parar

- Abra a aba Feeds e leia a linha de status.
- Verifique se o endereço abre em um navegador.
- Toque em **Check now** uma vez.
- Alguns feeds precisam de outro endereço (o link RSS, não o site).
