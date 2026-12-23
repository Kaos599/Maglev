---
title: "Permissões do Android usadas pelo Maglev"
description: "Todas as permissões do Android que o Maglev declara, o recurso que precisa de cada uma, como desativá-las depois e as permissões sensíveis que ele nunca pede."
sidebar:
  order: 4
---

O Maglev pede apenas permissões de que um gerenciador de downloads precisa. A maioria são permissões normais, que o Android concede na instalação sem perguntar. Você só vê um pedido para notificações (Android 13 ou superior), armazenamento (Android 10 ou anterior) e a isenção de bateria quando toca em **Allow** na primeira inicialização.

## O que o Maglev declara

| Permissão | Por que o Maglev usa |
| --- | --- |
| `INTERNET` | Baixa arquivos e torrents, abre páginas de vídeo e verifica novas versões. |
| `ACCESS_NETWORK_STATE` | Lê se você está online e se a conexão é Wi-Fi ou dados móveis, para que Wi-Fi only e outras regras de rede possam valer. |
| `CHANGE_NETWORK_STATE` | Permite que o Boost peça uma conexão de dados móveis enquanto um download também usa Wi-Fi, para os dois rodarem juntos. |
| `ACCESS_WIFI_STATE` | Lê se você está no Wi-Fi, para Wi-Fi only, e mantém o Wi-Fi ativo durante o download. Não lê o nome da sua rede. |
| `WAKE_LOCK` | Mantém o processador e o Wi-Fi acordados enquanto um download roda, para que ele não seja cortado quando a tela desliga. |
| `FOREGROUND_SERVICE` | Executa downloads em um serviço em primeiro plano com uma notificação, para que o Android não os pare quando você sai do app. |
| `FOREGROUND_SERVICE_DATA_SYNC` | Declara o tipo de serviço para mover dados em segundo plano. |
| `FOREGROUND_SERVICE_SPECIAL_USE` | Declara o tipo de serviço para transferência ponto a ponto no Android 14 ou superior, que não tem limite de seis horas. |
| `POST_NOTIFICATIONS` | Mostra o progresso dos downloads, avisos de conclusão e a notificação do serviço. No Android 13 ou superior, o Android pergunta antes de o Maglev poder exibi-las. |
| `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` | Abre a tela de bateria do Android na primeira inicialização, para você deixar o Maglev continuar rodando. O Android mostra a própria confirmação. |
| `WRITE_EXTERNAL_STORAGE` | Salva arquivos concluídos em Download/Maglev no Android 10 ou anterior. É limitada a essas versões, então o Android mais novo não a pede. |

O módulo do motor também declara duas permissões normais: `RECEIVE_BOOT_COMPLETED`, para reiniciar downloads inacabados depois de um reinício ou de uma atualização do app, e `POST_PROMOTED_NOTIFICATIONS`, para a notificação de download poder aparecer como Live Update no Android 16 ou superior.

## Permissões do atualizador

O atualizador integrado adiciona estas permissões ao manifesto. Uma versão feita para uma loja remove o atualizador e estas permissões, porque a loja instala as atualizações.

| Permissão | Por que o atualizador usa |
| --- | --- |
| `REQUEST_INSTALL_PACKAGES` | Entrega um APK do Maglev baixado ao instalador do Android. |
| `UPDATE_PACKAGES_WITHOUT_USER_ACTION` | Permite que uma atualização do mesmo instalador pule a tela de confirmação no Android 12 ou superior. |
| `ENFORCE_UPDATE_OWNERSHIP` | Permite que o atualizador reivindique a propriedade da atualização no Android 14 ou superior, para o Android aceitá-la. |

## O que o Maglev não pede

O Maglev nunca pede localização. Também não pede permissões de contatos, câmera, microfone, telefone, SMS ou overlay. As permissões de overlay (`SYSTEM_ALERT_WINDOW`), biometria (`USE_BIOMETRIC`) e impressão digital (`USE_FINGERPRINT`) são bloqueadas explicitamente, então ficam fora do app mesmo se uma biblioteca as pedir. O Maglev não usa nenhuma delas.
