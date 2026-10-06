import { useState } from "react";
import {Button, Checkbox } from 'react-uxp-spectrum';

export const MessagePopup = ({ dialog }) => {

  const buttonHandler = (ok) => {
    dialog.close(ok);
  }

  const message = "Have you done export PNG manullay? Select a layer, File > Export > Quick Export AS PNG. If done, select Continue."

  return (
    <form method="dialog" className="aboutDialog">
      <sp-body> {message} </sp-body>
        <Button
            quiet
            onClick={(()=>buttonHandler(true))}
            >
            Continue
          </Button>
          <Button
            variant="secondary"
            quiet
            onClick={() => buttonHandler(false)}
            >
            Cancel
          </Button>
    </form>
  );
}

export default MessagePopup;