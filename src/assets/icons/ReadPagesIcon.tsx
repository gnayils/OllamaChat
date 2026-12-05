import React from 'react';

interface ReadPagesIconProps {
  className?: string;
}

/**
 * Full-page search reading toggle icon
 * Uses currentColor for theme adaptation
 */
const ReadPagesIcon: React.FC<ReadPagesIconProps> = ({ className = 'w-4 h-4' }) => {
  return (
    <svg
      className={className}
      viewBox="0 0 1024 1024"
      fill="currentColor"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M213.333333 85.333333h597.333334c23.552 0 42.666667 19.114667 42.666666 42.666667v768c0 23.552-19.114667 42.666667-42.666666 42.666667H213.333333c-23.552 0-42.666667-19.114667-42.666666-42.666667V128c0-23.552 19.114667-42.666667 42.666666-42.666667zM256 170.666667v682.666666h512V170.666667H256z"
      />
      <path d="M597.333333 170.666667v170.666666h170.666667L597.333333 170.666667z" />
      <path d="M341.333333 426.666667h341.333334v42.666666H341.333333zM341.333333 554.666667h341.333334v42.666666H341.333333zM341.333333 682.666667h213.333334v42.666666H341.333333z" />
    </svg>
  );
};

export default ReadPagesIcon;
