---
title: "Bloqueio de anúncios e privacidade do navegador"
description: "Gerencie listas de filtros, regras de pop-ups e redirecionamentos, cookies e dados de sites no navegador integrado do Maglev no Android para navegar com mais limpeza."
sidebar:
  order: 22
---

O navegador do Maglev bloqueia anúncios, rastreadores e pop-ups com o motor de bloqueio do Brave (adblock-rust) e listas completas compatíveis com o uBlock Origin.

## Listas de filtros

O bloqueio de anúncios vem ativado por padrão. Abra **Settings → Browser → Filter lists** para ver o que está ligado:

- Listas **Built in**, como EasyList, EasyPrivacy, filtros do uBlock Origin, proteção contra badware, correções unbreak, correções do Maglev e a lista de rastreadores e telemetria do HaGeZi.
- Grupos para **Malware**, **Multipurpose**, **Annoyances** e **Regions**. Uma lista que você ativar é baixada para o seu celular.
- **Add list address** para uma lista que você mesmo encontrou, e **Update now** para atualizar tudo.

As listas são atualizadas diariamente em **Settings → Updates**, e uma lista quebrada nunca é aplicada.

## Desligar o bloqueio para um site

Em **Settings → Browser → Ads and pop-ups → Allowed sites**, adicione um site que deve mostrar seus anúncios. Todos os outros sites continuam bloqueados. O menu do navegador também tem uma opção de recarregar sem bloqueio.

## Pop-ups e redirecionamentos

- **Ask me**: um cartão pergunta antes de um site abrir um pop-up.
- **Always block**: nada abre sem um toque.
- **Always allow**: todo pop-up abre.
- **Sites with their own setting** guarda exceções por site, incluindo **Block automatic redirects** e **Add destination** para redirecionamentos que você quer permitir.
- **Blocked pop-ups** lista o que foi impedido.

## Privacidade e dados de sites

Em **Settings → Browser → Privacy and site data**:

- **Private browsing** ativa o modo privado.
- **Save history**, **Suggest from history** e **Clear history when Maglev closes** controlam o que é mantido.
- **Keep pop-up and ad choices from private tabs** decide se as escolhas feitas em uma aba privada sobrevivem a ela.
- **Clear browsing data** limpa cookies, cache e histórico de uma vez.

A navegação privada nunca envia os cookies da sua conta autenticada, então downloads de vídeo que precisam de uma conta são recusados ali. Use uma aba normal ou **Sites that use your account**.

## O bloqueio pode quebrar uma página

Se uma página se comportar mal com o bloqueio ativado, permita aquele site, recarregue sem bloqueio ou desative a lista que causou o problema em Filter lists. Relate uma página quebrada por uma lista padrão para que correções do Maglev possam ser adicionadas.
