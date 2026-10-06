import { FC, ReactNode, useState } from 'react';
import TabTitle from './TabTitle';

interface Props {
  children: ReactNode[];
  selectedTab:number;
  setSelectedTab:any;
};

const Tabs: FC<Props> = ({ children, selectedTab, setSelectedTab }) => {
  // const [selectedTab, setSelectedTab] = useState(0);
  return (
    <div>
        {children.map((item:any, index) => (
          <TabTitle
            key={index}
            title={item.props.title}
            index={index}
            setSelectedTab={setSelectedTab}
          />
        ))}
      {children[selectedTab]}
    </div>
  );
};

export default Tabs;
