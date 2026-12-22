# Para onde vão os arquivos baixados

_Encontre os arquivos em Download/Maglev, escolha uma pasta personalizada ou cartão SD no Android, entenda a cópia ao concluir e evite o limite de 4 GB do FAT32._

**Resposta rápida:** Por padrão, o Maglev salva tudo dentro de Download/Maglev no seu celular, para que gerenciadores de arquivos e apps de galeria vejam na hora.

## Para onde foi meu download?

Os downloads concluídos ficam em `Download/Maglev`, a menos que você tenha mudado a pasta ou escolhido uma para aquele download. Com **Sort by type** ativado, eles ficam um nível mais fundo, em **Videos**, **Music**, **Documents**, **Archives**, **Apps**, **Images** ou **Other**. Abra o item em **Transfers** e toque em **Open folder** para vê-lo.

Se não estiver lá:

- **Ainda baixando:** ele está em **Transfers**, ainda não na pasta. Um torrent concluído pode mostrar **Moving files** enquanto é movido para o lugar.
- **Você escolheu uma pasta:** uma pasta escolhida para um download é usada como está, sem pastas de tipo.
- **O acesso à pasta foi perdido:** o Maglev salva no armazenamento do app e a página Storage informa isso. Escolha a pasta de novo.
- **O arquivo foi apagado fora do Maglev:** o item mostra **File deleted outside Maglev** e oferece **Download again**.

**Settings → Storage** mostra a pasta de downloads atual e os nomes das pastas de tipo.

  ![Configurações de armazenamento: Download/Maglev, Change folder, Sort by type ativado e as pastas de tipo Videos, Music, Documents, Archives, Apps, Images e Other.](/maglev/docs/screens/storage-and-folders-01.webp)

## Pasta padrão

Os downloads vão para `Download/Maglev` no armazenamento interno. Em uma instalação nova, **Sort by type** também vem ativado, então os arquivos concluídos vão para uma pasta do seu tipo: **Videos**, **Music**, **Documents**, **Archives**, **Apps**, **Images** ou **Other**. Desative ou renomeie as pastas em **Settings → Storage**.

## Escolher outra pasta

1. Abra **Settings → Storage**.
2. Toque em **Change folder**.
3. Escolha uma pasta no seletor do Android e conceda acesso.

Uma pasta escolhida para um download é usada como está, sem pastas de tipo.

## Liberar espaço

O Maglev verifica o espaço livre e pausa downloads antes de o seu celular encher. Quando isso acontece, o aviso de armazenamento oferece **Free up space**. A mesma tela abre pela página de um torrent. Ela mostra o espaço livre agora, quanto o Maglev mantém livre para o seu celular e seus downloads concluídos, do maior para o menor, para remover o que não precisa mais. Remover um download apaga seus arquivos, e a tela confirma o tamanho total antes.

## Por que não consigo salvar no meu cartão SD?

Um cartão SD formatado em **FAT32** não consegue guardar um único arquivo maior que **4 GB**. O Maglev não recusa um download maior ao iniciá-lo, então você só descobre tarde. Na maioria dos cartões, cada arquivo é copiado quando o download termina: se essa cópia falhar, o Maglev mantém o arquivo concluído no celular e mostra **Couldn't save to your folder**, e tenta copiar de novo quando você escolhe a pasta outra vez ou o Maglev reinicia. Quando o Maglev grava direto no cartão, o download para em 4 GB com **File is too large for this storage**. Salve arquivos grandes no armazenamento interno (`Download/Maglev`) ou use um cartão formatado em exFAT. Confira também se o Android ainda dá ao Maglev acesso à pasta escolhida no cartão.

- **O arquivo passa de 4 GB:** o limite é por arquivo, não por cartão. Use o armazenamento interno ou um cartão em exFAT.
- **O cartão foi removido ou o acesso foi retirado:** o Maglev pausa o download e oferece **Pick folder again**.
- **A pasta é somente leitura ou não pode ser gravada diretamente:** escolha outra pasta em **Settings → Storage → Change folder**.
- **O cartão está cheio:** libere espaço pelo aviso de armazenamento, ou remova downloads concluídos.

O Maglev grava apenas em pastas que o Android permite que ele use. Escolha a pasta do cartão no seletor do Android e conceda acesso; depois o Maglev grava lá diretamente quando consegue, ou copia cada arquivo quando o download termina.

## Como destravar

Consulte [Mensagens de erro de armazenamento](/maglev/docs/errors/storage) para códigos como `DISK_FULL`, `PERMISSION`, `STORAGE_UNAVAILABLE` e `FILE_TOO_LARGE`.
