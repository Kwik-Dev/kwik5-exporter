import { FC, ReactNode } from 'react';

type Props = {
  title: string;
  children: ReactNode;
};

const Tab: FC<Props> = ({ children }) => {
  return <div>{children}</div>;
};

export default Tab;
