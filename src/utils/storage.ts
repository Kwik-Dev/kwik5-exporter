import { storage } from 'uxp';

export const normalizePath = (path: string): string => {
  const userAgent = navigator.userAgent.toLowerCase();
  if (userAgent.includes("darwin")) { // macOS
    return path.replace(/\/+/g, '/').replace(/\/\.\.\//g, '/');
  } else {
    return path.replace(/\\/g, '/').replace(/\/+/g, '/');
  }
};


export const isUpdated = async (
  after: number,
  folder: storage.Folder,
  attempts = 2000
): Promise<boolean> => {
  let attemptsLeft = attempts;

  const entries = await folder.getEntries();
  let files = entries.filter(entry => entry.isFile);

  //console.log("isUpdated", after, folder.nativePath)
  while (files.length < after && attemptsLeft > 0) {
    const entries = await folder.getEntries();
    files = entries.filter(entry => entry.isFile);
    await new Promise((resolve) => setTimeout( async () =>{
      resolve(true)}, 50));
    attemptsLeft -= 1;
  }
  //
  if (attemptsLeft < 0 ){
    console.warn('isUpdated', folder.nativePath, attemptsLeft);
  }
  return attemptsLeft > 0
};

export const isFolder = async (folderName, parentFolder): Promise<boolean> => {
  let destArr = (await parentFolder.getEntries()).filter(entry => entry.name == folderName);
  return destArr.length > 0 && destArr[0].isFolder;
}

export const isFile = async (folderName, parentFolder): Promise<boolean> => {
  let destArr = (await parentFolder.getEntries()).filter(entry => entry.name == folderName);
  return destArr.length > 0 && destArr[0].isFile;
}

export const getFolder = async (folderName, parentFolder): Promise<storage.Folder> => {
  // console.log(folderName, parentFolder.name);
  try {
    const destArr = (await parentFolder.getEntries()).filter(entry => entry.name == folderName);
    if (destArr.length == 0) {
      return  await parentFolder.createFolder(folderName);
    } else {
      return destArr[0];
    }
  }catch(e) {
    console.log("Error", folderName, parentFolder.name);
    console.log(e)
  }
}

export async function copyAll(src, dist, ignoreList = [".ignore"]){
  const entries = await src.getEntries();
  try{
    for (var i = 0; i < entries.length; i++) {
      let element = entries[i];
      if (ignoreList.indexOf(element.name) !== -1) {
        continue; // Skip this file/folder if it's in the ignore list
      }
      
      if (element.isFile && element.name !=".ignore"){
        // console.log(element)
        element.copyTo(dist, {overwrite:false})
      }else if (element.isFolder) {
        // console.log("", element)
        let folder = await getFolder(element.name, dist);
        await copyAll(element, folder, ignoreList);
      }
    }
  }catch(error){
    console.log(error)
  }
}

const fs = storage.localFileSystem;


export async function readHistory(path) {
  try {
      const projectFolder = await fs.getEntryWithUrl(`file:${path}`);
      const returnFile = await projectFolder.getEntry('kwik-history.json');
      const data = JSON.parse((await returnFile.read({format: storage.formats.utf8})).toString());
      return data;
  } catch (e) {
  }
  return [];
}


export async function writeHistory(path, data){
  try {
    const projectFolder = await fs.getEntryWithUrl(`file:${path}`);
    const file = await projectFolder.createEntry('kwik-history.json', {type: storage.types.file, overwrite: true});
    if (file.isFile) {
        await file.write(JSON.stringify(data), {append: false});
        return true;
    }
  } catch (e) {
  }
  return false
  // const data = ["/SingleBook/Photoshop/book"];
  // return await dataFile.write(JSON.stringify(data), {append: false, format: storage.formats.utf8})

}

export function isLayerOutOfBounds(app, layer) {
  // Get document and layer bounds
  const doc = app.activeDocument
  const layerBounds = layer.bounds;

  // Check if any corner of the layer extends beyond document bounds
  return (
    (0 >= layerBounds.right) ||
    (doc.width <= layerBounds.left) ||
    (0 >= layerBounds.bottom) ||
    (doc.heigth <= layerBounds.top) )
}
