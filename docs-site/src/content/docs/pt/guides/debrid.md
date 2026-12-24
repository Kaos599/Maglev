---
title: "Serviços de debrid com o Maglev"
description: "Conecte sua própria conta TorBox, AllDebrid, Real-Debrid ou Offcloud para transformar torrents em downloads diretos no Maglev, sem compartilhar com peers."
sidebar:
  order: 16
---

<div class="maglev-tldr">
  <strong>Resposta rápida:</strong> Conecte sua conta em <strong>Settings → Debrid services</strong> e escolha <strong>Debrid</strong> ao adicionar um torrent.
</div>

Um serviço de **debrid** baixa um torrent nos próprios servidores e entrega os arquivos por um link direto rápido. É um serviço pago que você assina por conta própria. O Maglev funciona igual sem um.

## Conectar um serviço

1. Abra **Settings → Debrid services**.
2. Ative **Use debrid**.
3. Toque em um serviço em **Services**: **TorBox**, **AllDebrid**, **Real-Debrid** ou **Offcloud**.
4. Entre no site do serviço com o código ou PIN que o Maglev mostra, ou cole uma chave de API.

Todo serviço de debrid no Maglev é marcado como Experimental. Cada um precisa de um plano pago nesse serviço que permita acesso por apps, e pode não funcionar em todas as contas. Contas TorBox Free funcionam no site do TorBox; um plano pago do TorBox permite que o Maglev as use.

## Adicionar um torrent com debrid

Quando **Use debrid** está ativado, Add torrent mostra uma escolha entre **Direct** e **Debrid · \<service\>**. **Direct** baixa de pessoas que estão compartilhando o torrent; **Debrid** pede ao serviço para buscá-lo e depois salva os arquivos no seu celular.

Em **Settings → Debrid services → Adding torrents**:

- **Default for new torrents** é a escolha com que Add torrent começa. Você pode mudar a cada torrent.
- **If the service doesn't have it** escolhe o que acontece quando o serviço ainda não tem o torrent em cache: **Ask**, **Fetch it there** (usa um dos downloads ativos da sua conta) ou **Download directly**.
- **Remove from the service after download** libera o espaço da sua conta quando os arquivos já estão no celular.

## Privacidade

O serviço vê cada torrent que você envia a ele e o seu endereço IP. Os peers veem o serviço, não você. Com Debrid, um magnet não é procurado por meio de peers.

## Limites

- Um serviço de debrid pode recusar um torrent, ficar sem vagas ou sair do ar. O Maglev oferece baixar diretamente em vez disso.
- Desconectar um serviço para as transferências que o usam. Arquivos inacabados ficam nos seus downloads e nada é apagado.
- O Debrid cuida de torrents. Links de arquivos e vídeos baixam do jeito normal.
