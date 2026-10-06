import { shell, storage } from 'uxp';
import {copyAll} from '../utils/storage'

export const loadSimulatorHandler = async(path) =>{
  console.log("loadSimulator")
  const userAgent = navigator.userAgent.toLowerCase();
  if (userAgent.includes("darwin")) { // macOS
    try {
      // Construct the custom URI with "open"
      const formattedPath = path.replace(/\\/g, "/"); // Ensure forward slashes for URI
      const uri = `corona://open?url=file://${formattedPath}/main.lua`;
      await shell.openExternal(uri);
    } catch (error) {
      console.error("Error opening Corona Simulator:", error);
      await shell.openPath(path+"/..", "main.lua");
    }
  } else if (userAgent.includes("win")) { // Windows
    try {
      // Construct the custom URI with "open"
      const formattedPath = path.replace(/\\/g, "/"); // Ensure forward slashes for URI
      const uri = `solar2d://open?url=file://${formattedPath}/main.lua`;
      await shell.openExternal(uri);
    } catch (error) {
      console.error("Error opening Solar2D Simulator:", error);
      await shell.openPath(path+"/..", "main.lua");
    }
  }
}