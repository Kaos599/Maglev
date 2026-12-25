mod fs;
mod opened_file;
mod sparse;

pub use fs::{FilesystemStorage, FilesystemStorageFactory, READ_ONLY_FILES};
pub use opened_file::OurFileExt;
