---
title: "Notificações e execução em segundo plano"
description: "Mantenha downloads rodando com a tela desligada, escolha como as notificações aparecem e use os controles da notificação e das Configurações rápidas."
sidebar:
  order: 20
---

O Maglev roda downloads em um serviço em primeiro plano com uma notificação persistente. O Android exige essa notificação para o trabalho continuar quando você sai do app ou desliga a tela.

<figure class="maglev-shot">
  <img src="/maglev/docs/screens/notifications-and-background-01.webp" alt="Configurações de notificações: uma prévia do aviso resumido com Pause all e Stop Maglev, a escolha One summary e One per download, Own notification for big downloads, Finished-download alerts e Live progress in status bar." width="540" height="1200" loading="lazy" />
</figure>
## Escolher como as notificações aparecem

Abra **Settings → Notifications**:

- **How downloads look in notifications**: **One summary** coloca tudo em uma notificação com uma barra de progresso. **One per download** dá a cada download sua própria barra, com Pause e Cancel, para até cinco.
- **Own notification for big downloads**: downloads acima de 1 GB ganham uma notificação própria quando você usa One summary.
- **Finished-download alerts**: abre as configurações de notificação do Android para o som e o banner de conclusão.
- **Live progress in status bar** (Android 16 e posterior): abre as configurações de Live Updates do Android.

A prévia na tela mostra cada escolha como ela vai aparecer.

## Controles na notificação

A notificação persistente tem até três ações:

- **Pause all** segura todas as transferências em andamento.
- **Resume all** inicia as transferências que o Pause all parou. Um download que você mesmo pausou continua pausado.
- **Stop Boost mode** aparece enquanto o Boost está rodando.
- **Stop Maglev** encerra o trabalho em segundo plano até você abrir o app de novo.

O bloco de Configurações rápidas faz o mesmo com um toque: pausa tudo enquanto algo roda, retoma tudo enquanto está pausado, ou abre o Maglev quando nada está rodando.

## Manter os downloads rodando

Se os downloads param quando a tela desliga:

1. Permita notificações para o Maglev. Sem elas, o Android pode interromper o trabalho em segundo plano mais cedo.
2. Abra **Settings → Apps → Maglev → Battery** do Android e defina como **Unrestricted**.
3. Se o fabricante do celular adiciona seu próprio encerrador de apps, procure-o em [dontkillmyapp.com](https://dontkillmyapp.com).
4. Verifique se uma regra de pausa não está segurando a transferência (Wi-Fi only, VPN only, bateria, agendamento).

Deslizar o Maglev para fora dos Recentes não para os downloads ativos. **Stop Maglev** para. Veja [Downloads param em segundo plano](/maglev/docs/troubleshooting/background) para a lista completa.

## Depois de reiniciar

**Resume after restart** em **Settings → Adding and finishing** decide se o Maglev retoma os downloads depois que o celular reinicia. **Close when done** permite que o Maglev se encerre sozinho quando tudo terminar.
