# Mensagens de erro de armazenamento

_Resolva erros de armazenamento no Maglev: pouco espaço, limite de 4 GB do FAT32 em cartões SD, pastas ausentes, caminhos somente leitura e permissões._

Mensagens sobre salvar arquivos, espaço livre, cartões SD ou permissões de pasta.

Relacionado: [Onde os arquivos vão](/maglev/docs/guides/storage-and-folders)

## Mensagens

### Storage full

Seu celular não tem espaço livre suficiente para este download.

**O que fazer:** Libere espaço pelo aviso de armazenamento, ou remova arquivos antigos, e retome.

Relacionado: [Onde os arquivos vão](/maglev/docs/guides/storage-and-folders)

Code: DISK_FULL

### Can't save to this folder

O Android removeu o acesso do Maglev à pasta de downloads escolhida.

**O que fazer:** Toque em **Pick folder again** e escolha sua pasta.

Relacionado: [Onde os arquivos vão](/maglev/docs/guides/storage-and-folders)

Code: PERMISSION

### Storage isn't available

A pasta ou o cartão SD escolhido está desmontado ou desconectado.

**O que fazer:** Reinsira o cartão SD ou toque em **Pick folder again** para voltar a `Download/Maglev`.

Relacionado: [Onde os arquivos vão](/maglev/docs/guides/storage-and-folders)

Code: STORAGE_UNAVAILABLE

### File is too large for this storage

Cartões SD FAT32 mais antigos não conseguem armazenar um único arquivo maior que 4 GB.

**O que fazer:** Salve o download no armazenamento interno (`Download/Maglev`).

Relacionado: [Onde os arquivos vão](/maglev/docs/guides/storage-and-folders)

Code: FILE_TOO_LARGE

### Couldn't copy file to your folder

O Maglev concluiu o download, mas não conseguiu movê-lo para a pasta escolhida.

**O que fazer:** Verifique o espaço livre e as permissões da pasta, depois toque em **Retry**.

Code: COPY_FAILED
