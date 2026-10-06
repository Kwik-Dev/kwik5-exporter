import { useState } from "react";
import {Button, Checkbox } from 'react-uxp-spectrum';
import { storage } from 'uxp';


export const NewProjectPopup = ({ dialog, projectFolder, setProjectFolder }) => {

  const [portrait, setOrientation] = useState(true);
  const [distFolder, setDistFolder] = useState(projectFolder);

  const buttonHandler = (reason) => {
    const retObj = {
      reason,
      orientation : portrait? "portrait":"landscape",
      distFolder:distFolder,
    }
    dialog.close(retObj);
  }

  const newProjectFolderHandler = async (event) =>{
    const fs = storage.localFileSystem;
    let folder = await fs.getFolder();
    setDistFolder(folder)
    console.log(folder.nativePath);

  }

  const handleInputChange = (event)=> {
    const target = event.target;
    const name = target.name;
    if (name == "portrait" ){
      setOrientation(target.value)
    } else {
      setOrientation(target.value)
    }
  }

  return (
    <form method="dialog" className="aboutDialog">
      <div className="column">
        <div>
          <sp-heading size="XXS">Orientation：
          <input type="radio" id="portrait" style={{
            transform: 'translate(4px,10px)',
            backgroundColor: '#464647',
            appearance: 'none',
            width: '16px',
            height: '16px',
            borderRadius: '2px',
            border: '0px solid #cccccc',
            position: 'relative'
          }} name="orientation " value="portrait" checked={portrait}  onChange={handleInputChange}/>
          portrait
          <input type="radio" id="landscape" style={{
            transform: 'translate(4px,10px)',
            backgroundColor: '#464647',
            appearance: 'none',
            width: '16px',
            height: '16px',
            borderRadius: '2px',
            border: '0px solid #cccccc',
            position: 'relative'
          }} name="orientation " value="landscape" checked={!portrait} onChange={handleInputChange}/>
          landscape
          </sp-heading>
        </div>

        <sp-heading size="XXS">Location: {distFolder.nativePath}</sp-heading>

        <footer style={{ marginTop: '20px', display: 'flex', gap: '10px' }}>
          <Button
            quiet
            onClick={newProjectFolderHandler}
            >
            Browse
          </Button>
          <Button
            variant="secondary"
            quiet
            onClick={() => buttonHandler("reasonCanceled")}
            >
            Cancel
          </Button>
          <Button
            variant="primary"
            onClick={() => buttonHandler("OK")}>
            Export
          </Button>

        </footer>
      </div>
    </form>
  );
}

export default NewProjectPopup;