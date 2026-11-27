import React, { useState, useEffect, useRef } from 'react';
import ReactDOM from 'react-dom'
import './style.css';
import { storage, shell } from 'uxp';

import Spectrum, { ActionButton, Checkbox, Textfield} from 'react-uxp-spectrum';
// import StyledComponents from "./components/StyledComponents";

import Tab from './components/Tab';
import Tabs from './components/Tabs';

import { publishCodeHandler } from './commands/publishCodeHandler';
import { newProjectHandler, newBookHandler } from './commands/newProjectHandler';
import { validateLayerNamesHandler } from './commands/validateLayerNames';
import { publishAssetsHandler } from './commands/publishAssetHandler';
import { selectPSDHandler,getKwikConfig, selectPSDs, setKwikConfig, setDndSorted } from './commands/selectPSDHandler';
import { selectProjectBookHandler } from './commands/selectAppFolderHandler';
import { selectProjectFolderHandler } from './commands/selectProjectFolderHandler';

//import { PhotoshopTable } from "./components/PhotoshopTable"
import {DroppableTable} from './components/DroppableTable';
import { HistoryTable } from "./components/HistoryTable"
import { publishSelectionsHandler } from './commands/publishSelectionsHandler';
import { publishScenesIndex } from './commands/publishScenesIndex';
import { loadSimulatorHandler } from './commands/simulatorHandlerHandler';
//
import { PublishPopup} from './components/PublishPopup';
import { MessagePopup} from './components/MessagePopup';

import { NewProjectPopup} from './components/NewProjectPopup'
import { GroupsTable} from './components/GroupsTable'
import { unmergeHandler, unmergeCancelHandler, initListener as groupsInit, loadUnmergedGroups } from './commands/groupsHandler'

import {readHistory,writeHistory, getFolder} from './utils/storage'
import { start as startExporter, stop as stopExporter, readKwikConfig, sessionForRoot, entryOrNull } from './exporter'

// What `projectFolder` holds until the user picks one. Starting the exporter on
// this string would create (or fail to create) a folder named after it at the
// volume root, once a second, forever.
const NO_PROJECT = 'please set a kwik project folder'

//import { SortSampleApp } from './components/SortSampleApp';

// import { DroppableListBoxExample } from './components/DroppableListBoxExample.tsx_'
// import { TextFonts } from 'photoshop/dom/collections/TextFonts';

import {alert, confirm, showToast, setToastCallback} from "./photoshop/scripts";
import { exportLayerTest } from './photoshop/publishImages';
import { createSafeAreaLayer, createSafeAreaGuides } from './photoshop/createSafeArea';

//import { atom } from 'nanostores'

// import {$e2e} from "./tests/e2e.test"

const App: React.FC<any> = () => {

  //const [token, setToken] = useState(false);
  //const [entry, setEntry] = useState(null);

  /*
    projectRoot/App/book
  */


  //// Publish with export image
  // const docLayers = app.activeDocument.layers;
  //   exportLayer

  //// Publish without export image - Refresh
  // const docLayers = app.activeDocument.layers;
  //   scaffoldLayer
  //   render models/page/
  //                     /components
  //                     /events
  //                     /layers
  //    if layer is not found, rename .lua to .lua.bak
  //    if layer has a binded component or an event
  //       layer.type = {button, animation ..}, layer.events = {drag, select..}
  //   render page.json or page.lua
  //
  //   list .lua.bak for removed events or components
  //   list components/actions/events
  //
  //   if user select a layer in Layer panel
  //      update Kwik original Layer Props Panel
  //         lists components
  //   current model.lua or .json does not relate an event with a component.
  //   This is done by a button editor or by a action editor
  //   for a component/action to dispatch a selected event.
  //   each event has a corresponding action.
  //
  //   so UI for user to add an event, it creates an event in scens/page.lua
  //   and also create eventname.lua in models/page/events folder.
  //   eventname.lua has a props table for actions.


  ////////

  const openProjectHandler = async() =>{
    // list the projects
    // user selects a project
    //   getEntryForPersistentToken(token)
    // list .psd from views/index.lua or index.json
    // open the psd of the first order
  }

  const newDocumentHandler = async() =>{
    // new psd
    //   views/index.lua to add the entry
  }

  const openDocumentHandler = async() =>{
    // user selects a psd in the list
  }

  // const [isReset, setIsReset]             = useState(false);
  // const [isResetBook, setIsResetBook]     = useState(false);
  // const [isResetProj, setIsResetProj]     = useState(false);
  const [isSkipScenes, setIsSkipScenes]  = useState(false);
  const [psds, setPSDs]                   = useState([])
  const [selections, setSelections]       = useState([])
  const [psdFolder, setPSDFolder]         = useState()
  // The sentinel is compared against, not merely checked for emptiness: the
  // exporter client below must not start polling a path that only means
  // "the user has not chosen anything yet".
  const [projectFolder, setProjectFolder] = useState({nativePath: NO_PROJECT})
  // const [solar2DFolder, setSolar2DFolder] = useState({nativePath:'please set a Solar2D folder'})


  const [history, setHistory]             = useState([])

  const [bookFolder, setBookFolder] = useState({nativePath:'please set a folder of a book under App'});
  const [isAll, setIsAll]           = useState(false)
  // Page-list filter. It lives here rather than in DroppableTable because the
  // field sits beside the "Open" button, above the list.
  const [psdFilter, setPsdFilter]   = useState('')
  // Remounts the (uncontrolled) field on Clear, which is how its text is emptied.
  const [psdFilterEpoch, setPsdFilterEpoch] = useState(0)
  const clearPsdFilter = () => {
    setPsdFilter('')
    setPsdFilterEpoch((epoch) => epoch + 1)
  }
  const [textRange, setTextRange]   = useState("")
  const [projectName, setProjectName] = useState("Kwik5 Proj")
  const [bookName, setbookName]     = useState("book")
  const [withSample, setWithSample] = useState(true); //only create Photoshop folder wi/o landscape/portrait.psd
  const [groups, setGroups]         = useState([])
  const [toastMessage, setToastMessage] = useState("")
  // Bumped when an exporter command finishes, so the file list re-checks its
  // previews (mtime-cached: only pages that actually changed are re-read).
  const [thumbVersion, setThumbVersion] = useState(0)

  const showToastLocal = (message, options = {}) => {
    setToastMessage(message);
    setTimeout(() => {
      setToastMessage("");
    },  3000);
  }

  const onChange = () =>{
    // setIsReset(!isReset);
  }

  const onChangeBook = () =>{
    // setIsResetBook(!isResetBook);
  }

  const onChangeProj = () =>{
    // setIsResetProj(!isResetProj);
  }

  const onChangeSkipIndex = () => {
    setIsSkipScenes(!isSkipScenes)
  }

  const onAll = () =>{
    setIsAll(!isAll);
    if (!isAll){
      setTextRange("0-"+(psds.length-1))
      setSelections(psds)
    }else{
      setTextRange("")
      setSelections([])
    }
  }

  const onWithSample = () =>{
    setWithSample(!withSample)
  }

  const openProjectFolder = () => {
    shell.openPath(projectFolder.nativePath, "kwik project")
  }

  const openBookFolder = () => {
    shell.openPath(bookFolder.nativePath, "kwik App/book")
  }

  const loadSimulator =() =>{
    loadSimulatorHandler(bookFolder.nativePath+"/../..")
  }

  const selectProjectFolder = async (isResetProj) =>{
    const folder:any = await selectProjectFolderHandler(isResetProj);
    if (folder && folder.nativePath.length > 0){
      setProjectFolder(folder)
      const data = await readHistory(folder.nativePath)
      setHistory(data)
    }

    if (isResetProj){
      await setKwikConfig(psdFolder, psds, folder, projectFolder, isResetProj)
    }

  }

  const initBookFolder = async (psdFolder, projectFolder) =>{
    const bookFolderPath = (await getKwikConfig(psdFolder)).output
    if (bookFolderPath){
      // const folder : storage.Folder = psdFolder;
      const path = projectFolder.nativePath + "/" + bookFolderPath;
      console.log(path)
      const fs = storage.localFileSystem;
      try{
        // const docFolder = await fs.getEntryWithUrl("file:/Users/ymmtny/Documents");
        // console.log(docFolder)
        const bookFolder = await fs.getEntryWithUrl(`file:${path}`);
        //const bookFolder = await fs.getFolder(`file:/${path}`);
        console.log(bookFolder.nativePath)
        setBookFolder(bookFolder);
      }catch(e){
        console.log(e)
      }
    }
  }

  const selectPSDFolder = async (isReset) =>{
    const psdFolder = await selectPSDHandler(isReset, setPSDs, setPSDFolder);
    //
    if (isReset){
        const folder:storage.Folder = psdFolder;
        const array = history.filter(entry=> entry == folder.nativePath)
        if (array.length == 0) {
          history.unshift(folder.nativePath)
          console.log("#",history);
          setHistory(history)
          await writeHistory(projectFolder.nativePath, history)
        }
        await initBookFolder(psdFolder, projectFolder)
      // https://forums.creativeclouddeveloper.com/t/can-uxp-open-a-folder-via-js-like-cep-does/7097/3
      // https://forums.creativeclouddeveloper.com/t/getting-the-parent-folder/6935/2
    }
  }

  const onHistoryClick = async(psdFolder) =>{
    console.log(psdFolder)
    await selectPSDs(setPSDs, setPSDFolder, psdFolder)
    await initBookFolder(psdFolder, projectFolder)
    setSelectedTab(0)
  }

  const onExportImageTest = async() =>{
    //await exportLayerTest(bookFolder)
    alert("Manually select a layer, File > Export > Quick Export As PNG")
  }

  const selectBookFolder = async (isResetBook) =>{
    const folder = await selectProjectBookHandler(isResetBook);
    if (folder){
      setBookFolder(folder);
      loadUnmergedGroups(folder, setGroups)
    }
    if (isResetBook){
      await setKwikConfig(psdFolder, psds, folder, projectFolder, isResetBook)
    }
  }

  const onTextfield = (event) =>{
    console.log(event.target.value)
  }

  const onProjectNameChange = (event) => {
    setProjectName(event.target.value)
  }

  const onBookNameChange = (event) => {
    setbookName(event.target.value)
  }

  ///
  const newProjectPopup = useRef();
  let newProjectDialog = null;
  const newProject = async (event) =>{
    //dialog
    if (!newProjectDialog) {
      newProjectDialog = document.createElement("dialog");
      // newProjectDialog.style.backgroundColor = '#464647';
      newProjectDialog.style.backgroundColor = '#464647';
      newProjectDialog.style.color = '#cccccc';
      newProjectDialog.style.border = '1px solid #464647';
      ReactDOM.render(<NewProjectPopup dialog={newProjectDialog} projectFolder = {projectFolder} setProjectFolder={setProjectFolder} />, newProjectDialog);
    }
    document.body.appendChild(newProjectDialog);

    const response = await newProjectDialog.uxpShowModal({
      title: "New Kwik Project",
      resize: "both",
      size: {
        width: 400,
        height: 200
      }
    });
    console.log("RESPONZE", response);
    // God, why have I to do that
    if (!response ||
      response === "reasonCanceled" ||
      response.reason === "reasonCanceled") {
      }else if (response.reason === "OK") {
        const folder = await getFolder(projectName, response.distFolder)
        setProjectFolder(folder)
        const bookFolder = await newProjectHandler(folder, response.orientation, bookName, withSample) //passing projectName to newProjectHandler
        setBookFolder(bookFolder)
      }
      newProjectDialog.remove();
  }

  // Add this function for the New Book dialog
  const newProjectBook = async () => {
    let dialog = document.createElement("dialog") as any;
    dialog.style.backgroundColor = '#464647';
    dialog.style.color = '#cccccc';
    dialog.style.border = '1px solid #464647';
    let bookNameInput = "";

    const DialogContent = ({ dialog }: { dialog: HTMLDialogElement }) => {
      const [input, setInput] = useState("");

      const handleInputChange = (e: any) => {
        setInput(e.target.value);
        bookNameInput = e.target.value; // Update bookNameInput on every change
      };

      const handleCreateClick = (e: any) => {
        e.preventDefault();
        bookNameInput = input;
        dialog.close("create");
      };

      const handleCancelClick = (e: any) => {
        e.preventDefault();
        dialog.close("cancel");
      };

      return (
        <div style={{ padding: 20, backgroundColor: '#464647', color: '#cccccc' }}>
          <sp-heading size="S">New Book</sp-heading>
          <Textfield
            placeholder="Book Name"
            value={input}
            onChange={handleInputChange}
            className="textField"
          />
          <div style={{ marginTop: 20, display: 'flex', gap: '10px' }}>
            <ActionButton onClick={handleCreateClick} className="action-button--cta">Create</ActionButton>
            <ActionButton onClick={handleCancelClick}>Cancel</ActionButton>
          </div>
        </div>
      );
    };

    ReactDOM.render(<DialogContent dialog={dialog} />, dialog);
    document.body.appendChild(dialog);

    const response = await dialog.uxpShowModal({
      title: "New Book",
      resize: "both",
      size: { width: 300, height: 120 }
    });

    dialog.remove();

    if (response === "create" && bookNameInput) {
      const bookFolder = await newBookHandler(projectFolder, bookNameInput);
      setBookFolder(bookFolder);
    }
  }


  ////
  const publishPopup = useRef(); // Reference for the <dialog> element
  let publishDialog = null;
  const messagePopup = useRef();
  let messageDialog = null;
  let isMessageOnce = true;

  const publishSelections = async (event) =>{
    //message
    let isContinue = true;
    if (isMessageOnce){
      if (!messageDialog) {
        messageDialog = document.createElement("dialog");
        messageDialog.style.backgroundColor = '#464647';
        messageDialog.style.color = '#cccccc';
        messageDialog.style.border = '1px solid #464647';
        ReactDOM.render(<MessagePopup dialog={messageDialog} />, messageDialog);
      }
      document.body.appendChild(messageDialog);

      isContinue = await messageDialog.uxpShowModal({
        title: "Export PNG Check",
        resize: "both",
        size: {
          width: 400,
          height: 100
        }
      });

      messageDialog.remove();
      isMessageOnce = false
    }

    if (isContinue){
      //dialog
      if (!publishDialog) {
        publishDialog = document.createElement("dialog");
        publishDialog.style.backgroundColor = '#464647';
        publishDialog.style.color = '#cccccc';
        publishDialog.style.border = '1px solid #464647';
        ReactDOM.render(<PublishPopup dialog={publishDialog} bookFolder = {bookFolder} setBookFolder={setBookFolder} />, publishDialog);
      }
      document.body.appendChild(publishDialog);

      const response = await publishDialog.uxpShowModal({
        title: "Export Settings",
        resize: "both",
        size: {
          width: 400,
          height: 200
        }
      });
      console.log("RESPONZE", response);
      // God, why have I to do that
      if (!response ||
        response === "reasonCanceled" ||
        response.reason === "reasonCanceled") {
        }else if (response.reason === "OK") {
          const props = {selections:selections, isAll:isAll, textRange:textRange,
            isExportImages:response.isExportImages, isExportCode:response.isExportCode, isExportThumbnails:response.isExportThumbnails}
          console.log("publishSelections",props);
          if (response.isExportImages || response.isExportThumbnails ){
            const message = await publishSelectionsHandler(props, psdFolder, bookFolder)
            showToast(message);
          }
          if (response.isExportCode){
            await publishScenesIndex(selections, bookFolder)
          }
        }
        publishDialog.remove();
    }
  }

  const publishCode = async (event) =>{
    event.preventDefault();
    if (event.altKey) {
      console.log("Alt is pressed")
    }else if (event.shiftKey){
     console.log("Shift is pressed")
    }
    await publishCodeHandler(event, psds, bookFolder, isSkipScenes)
    showToast("Done")
  }

  // Select just one layer with Export Images ON and it will export all page images;
  // Select more than one layer with Export Images ON and it will export only the selected layers images;
  // Select just one layer with Export Images OFF, press SHIFT key and click Publish: it will export only the selected layer image;

const publishAssets = async (event) =>{
  let isContinue = true;

    event.preventDefault();
     if (event.altKey) {
       console.log("Alt is pressed")
     }else if (event.shiftKey){
      console.log("Shift is pressed")
     }

    if (isMessageOnce){
      if (!messageDialog) {
        messageDialog = document.createElement("dialog");
        // messageDialog.style.backgroundColor = '#464647';
        // messageDialog.style.color = '#cccccc';
        // messageDialog.style.border = '1px solid #464647';
        ReactDOM.render(<MessagePopup dialog={messageDialog} />, messageDialog);
      }
      document.body.appendChild(messageDialog);

      isContinue = await messageDialog.uxpShowModal({
        title: "Export PNG Check",
        resize: "both",
        size: {
          width: 400,
          height: 100
        }
      });
      messageDialog.remove();
      isMessageOnce = false
    }

    if (isContinue){
      await publishAssetsHandler(event, psds, bookFolder)
      showToast("Done")
    }

  }

  const unmerge = async(event) =>{
    unmergeHandler({groups:groups, setGroups:setGroups, bookFolder:bookFolder})
  }

  const unmergeCancel = async(event) =>{
    await unmergeCancelHandler({groups:groups, setGroups:setGroups, bookFolder:bookFolder})
    if (bookFolder){
      loadUnmergedGroups(bookFolder, setGroups)
    }
  }

  const unmergeRefresh = async(event) =>{
    if (bookFolder){
      loadUnmergedGroups(bookFolder, setGroups)
    }
  }

  const onClickGroup = (idx, value)=>{
    console.log("onClickGroup", idx, value)
    groups[idx].selected = value
  }

  console.log("init", bookFolder)
  groupsInit(bookFolder, setGroups);

  // should call it now?
  const init =  async ()=>{
    //
    // kwik.json first (src/exporter/config.ts). Another process — the CLI, an
    // agent — can write {"root": …} before the panel is ever opened, and the
    // user who then opens it should land in that project instead of in a folder
    // picker. The persisted tokens below are the fallback, and are unchanged for
    // everyone who never writes the file.
    const config = await readKwikConfig().catch(() => null);
    const open = config && config.root ? await sessionForRoot(config.root).catch(() => null) : null;
    // The path in the file is only as good as the folder behind it: a project
    // that was moved or deleted must fall through to the picker, not leave the
    // panel rendering on a null entry.
    const restoredRoot = open && open.root ? await entryOrNull(open.root) : null;
    const restored = restoredRoot ? open : null;

    if (restored) {
      console.log("@ kwik.json", restored.root);
      setProjectFolder(restoredRoot);
      setHistory(await readHistory(restored.root));
    } else {
      const folder = await selectProjectFolderHandler(false);
      if (folder && folder.nativePath.length> 0 ){
        console.log("@", folder.nativePath)
        setProjectFolder(folder);
      }else{
        console.log("## something wrong to get project Folder")
      }
      if (folder && folder.nativePath) setHistory(await readHistory(folder.nativePath));
    }

    // Each folder independently: a config that carries the root but not the psd
    // folder should still fall back to its token, not lose everything.
    if (restored && restored.psdFolder) {
      await selectPSDs(setPSDs, setPSDFolder, restored.psdFolder);
    } else {
      await selectPSDFolder(false);
    }

    if (restored && restored.bookFolder) {
      setBookFolder(restored.bookFolder);
    } else {
      await selectBookFolder(false);
    }
  }

  /// jest runCLI is called from /src/controllers/PanelController.js, you can use nanostore to pass functions/props
  useEffect(() => {
    // Set up the toast callback
    setToastCallback(showToastLocal);
    init()
    // $e2e.set({"init":init, "psds":null});
  }, []); // [props.files, props.selected]

  // The exporter client polls whichever project folder the panel is on, so the
  // CLI can drive this panel without the user clicking anything (kwik5-CLI
  // SPEC section 28, PROTOCOL.md section 2). It lives here rather than in
  // main.js because it needs the resolved project folder, and it is stopped on
  // unmount so two panels never race for one command.
  const exporterRoot =
    projectFolder && projectFolder.nativePath && projectFolder.nativePath !== NO_PROJECT
      ? projectFolder.nativePath
      : "";
  useEffect(() => {
    if (!exporterRoot) return;
    startExporter(exporterRoot, {
      onCommand: (verb, id) => console.log("exporter: running", verb, id),
      onResult: (verb, ok, message) => {
        showToastLocal(`${verb} ${ok ? 'done' : 'failed'}${ok || !message ? '' : ': ' + message}`);
        if (ok) setThumbVersion((v) => v + 1);
      },
      // kwik.json was rewritten by another process: the client followed it, so
      // the panel follows the client. The comparisons are by path because each
      // resolution produces a new Entry object for the same folder — without
      // them every update would look like a change and restart the client.
      onConfig: async (open) => {
        if (open.root && open.root !== exporterRoot) {
          const root = await entryOrNull(open.root);
          if (root) setProjectFolder(root);
        }
        if (open.psdFolder) await selectPSDs(setPSDs, setPSDFolder, open.psdFolder);
        if (open.bookFolder) {
          setBookFolder((prev) => (prev && prev.nativePath === open.bookFolder.nativePath ? prev : open.bookFolder));
        }
      },
    }).catch((e) => console.warn("exporter: cannot start the client", e));
    return () => stopExporter();
  }, [exporterRoot]);


  // useEffect(() => {
  //   // $e2e.set({"init":null, "psds":psds});
  // }, [psds]); // [props.files, props.selected]

  const [selectedTab, setSelectedTab] = useState(0);


  return (
    <Tabs selectedTab={selectedTab} setSelectedTab={setSelectedTab}>
      <Tab title='Menu'>
        <div className="settings-section">
          <sp-heading size="XXS">Photoshop Files</sp-heading>
          <div className="button-group">
            <ActionButton onClick={() => selectPSDFolder(true)} className="action-button--primary">Open</ActionButton>
            <Textfield
              key={psdFilterEpoch}
              className="psd-filter-field"
              placeholder="Filter pages…"
              onInput={(e: any) => setPsdFilter(e && e.target ? e.target.value : '')}
            />
            {psdFilter && (
              <ActionButton quiet onClick={clearPsdFilter}>Clear</ActionButton>
            )}
          </div>

        <DroppableTable projectFolder = {projectFolder} files={psds} psdFolder={psdFolder} setSelections = {setSelections} setFiles = {setDndSorted} selected={isAll?true:null} bookFolder={bookFolder} setGroups={setGroups} thumbVersion={thumbVersion} filter={psdFilter} />

        </div>

        <div className="settings-section">
          <sp-heading size="XXS">Solar2D Project</sp-heading>
          <div className="button-group">
            <ActionButton onClick={() =>selectBookFolder(true)} className="action-button--primary">Select Book</ActionButton>
            <ActionButton onClick={openBookFolder} className="action-button--blue">Show Folder</ActionButton>
          </div>
          <sp-heading size="XXS">{bookFolder.nativePath.replace(projectFolder.nativePath, "")}</sp-heading>
        </div>

        <div className="settings-section">
          <sp-heading size="XXS">Publish</sp-heading>
          <div className="button-group">
            <ActionButton onClick={publishSelections} className="action-button--cta">Publish</ActionButton>
            <Textfield placeholder={textRange} className="textField" onChange={onTextfield}></Textfield>
            <Checkbox onChange={onAll}>all</Checkbox>
            <ActionButton onClick={loadSimulator} className="action-button--blue">Load Simulator</ActionButton>
          </div>
        </div>

        {toastMessage && (
          <div className="settings-section">
            <div style={{ 
              padding: '8px 12px', 
              backgroundColor: '#464647', 
              color: '#cccccc', 
              borderRadius: '4px',
              textAlign: 'center',
              fontSize: '12px'
            }}>
              {toastMessage}
            </div>
          </div>
        )}

        <div className="settings-section">
          <sp-heading size="XXS">Active Document</sp-heading>
          <div className="button-group">
            <ActionButton onClick={validateLayerNamesHandler} className="action-button--blue">Validate Name & Opacity</ActionButton>
            <ActionButton onClick={publishCode} className="action-button--primary">Export Code</ActionButton>
          </div>
          <div className="button-group">
            <Checkbox onChange={onChangeSkipIndex}>Skip scenes</Checkbox>
            <ActionButton onClick={publishAssets} className="action-button--primary">Export Images</ActionButton>
          </div>
        </div>

        <div className="settings-section">
          <sp-heading size="XXS">Layer Groups</sp-heading>
          <div className="button-group">
            <ActionButton onClick={unmerge} className="action-button--blue">Unmerge</ActionButton>
            <ActionButton onClick={unmergeCancel} className="action-button--blue">Cancel</ActionButton>
            <ActionButton onClick={unmergeRefresh} className="action-button--blue">Refresh</ActionButton>
          </div>
          <GroupsTable groups={groups} onClick = {onClickGroup} />
        </div>

        //
        {/*
        <SortSampleApp />
        <DroppableListBoxExample />
        <ActionButton onClick={newProjectHandler}>New Projectt</ActionButton>
        <ActionButton onClick={openProjectHandler}>Open Project</ActionButton>
        <ActionButton onClick={newDocumentHandler}>New Document</ActionButton>
        <ActionButton onClick={openDocumentHandler}>Open Document</ActionButton> */}
        {/* <StyledComponents exportLayer={layer} folder={entry} /> */}
      </Tab>
      <Tab title='History'>
        <HistoryTable projectFolder = {projectFolder} files={history} onClick={onHistoryClick} setHistory={setHistory} />
      </Tab>
      <Tab title='Settings'>
        <div className="settings-section">
          <sp-heading size="XXS">Kwik Project: {
              projectFolder.nativePath
                ? projectFolder.nativePath.split('/').filter(Boolean).pop()
                : ''
            }
          </sp-heading>
          <div className="button-group">
            <ActionButton onClick={() => selectProjectFolder(true)} className="action-button--primary">Select Folder</ActionButton>
            <ActionButton onClick={openProjectFolder} className="action-button--blue">Show Folder</ActionButton>
            <ActionButton onClick={newProjectBook} className="action-button--cta">New Book</ActionButton>
          </div>
          <sp-textfield
            class="custom-width"
            value={projectFolder.nativePath}
            placeholder="/Users/ymmtny/Documents/GitHub/kwik-visual-code/sample-projects"
          />
        </div>

        <div className="settings-section">
          <sp-heading size="XXS">New Project</sp-heading>
          <div className="button-group">
            <Textfield
              placeholder="Kwik5 Proj"
              value={projectName}
              className="textField"
              onChange={onProjectNameChange}
            />
            <Textfield
              placeholder="book"
              value={bookName}
              className="textField"
              onChange={onBookNameChange}
            />
          </div>
          <div className="button-group">
            <Checkbox onChange={onWithSample}>Include sample .psd</Checkbox>
          </div>
          <div className="button-group">
            <ActionButton onClick={newProject} className="action-button--cta">Create</ActionButton>
          </div>
        </div>

        <div className="settings-section">
          <sp-heading size="XXS">Tools</sp-heading>
          <div className="button-group">
            <ActionButton onClick={createSafeAreaLayer} quiet>Create Safe Area Layer 1920x1280</ActionButton>
          </div>
        </div>
      </Tab>
    </Tabs>
  )
}

export default App;
