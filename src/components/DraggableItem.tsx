import React from 'react';

const DraggableItem = ({ idx, item, onDragStart,  onDrop, onDragOver, selected }) => {
  const handleDragStart = (e) => {
    e.dataTransfer.setData('text/plain', JSON.stringify({'idx':idx, 'item':item})); // Set the data being dragged
    onDragStart();
  };

  const handleDrop = (e) => {
    e.preventDefault();
    const data = e.dataTransfer.getData('text/plain'); // Get the data being dropped
    onDrop(JSON.parse(data), {"idx":e.target.getAttribute('data-idx'), "value": e.target.getAttribute('data-value')});
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    // const data = e.dataTransfer.getData('text/plain'); // Get the data being dropped
    // onDragOver({"idx":e.target.getAttribute('data-idx'), "value": e.target.getAttribute('data-value')}, JSON.parse(data));
  };

  return (
    <div
      draggable
      onDragStart={handleDragStart}
      onDrop={handleDrop}
      onDragOver={handleDragOver}

    >
    <sp-menu-item key={idx} selected={selected} data-idx = {idx} data-value={item}>
      {idx} {item}
    </sp-menu-item>

    </div>
  );
};

export default DraggableItem;