import { useEffect, useRef, useState } from 'react';
import { sendExtensionMessage } from '../../shared/messaging';
import type { TabInfo } from '../../shared/messaging';
import { logger } from '../../utils/logger';

export function useAttachmentMenu(
  buttonRef: React.RefObject<HTMLButtonElement | null>,
  menuRef: React.RefObject<HTMLDivElement | null>,
) {
  const [isOpen, setIsOpen] = useState(false);
  const [tabs, setTabs] = useState<TabInfo[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const buttonRectRef = useRef<DOMRect | null>(null);

  const open = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    buttonRectRef.current = e.currentTarget.getBoundingClientRect();

    setIsLoading(true);
    try {
      const response = await sendExtensionMessage<{ tabs: TabInfo[] }>({ type: 'TAB_QUERY' });
      setTabs(response.tabs || []);
    } catch (error) {
      logger.error('[useAttachmentMenu] Failed to fetch tabs for dropdown:', error);
      setTabs([]);
    } finally {
      setIsLoading(false);
    }
    setIsOpen(true);
  };

  const close = () => setIsOpen(false);

  useEffect(() => {
    if (!isOpen) return;

    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      const isClickInsideButton = buttonRef.current?.contains(target);
      const isClickInsideMenu = menuRef.current?.contains(target);
      if (!isClickInsideButton && !isClickInsideMenu) {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen, buttonRef, menuRef]);

  // Position after the menu renders with its final tab content.
  useEffect(() => {
    if (!isOpen || !buttonRectRef.current) return;

    const frame = requestAnimationFrame(() => {
      if (!menuRef.current || !buttonRectRef.current) return;

      const buttonRect = buttonRectRef.current;
      const viewportHeight = window.innerHeight;
      const viewportWidth = window.innerWidth;
      const dropdownMaxHeight = 400;
      const dropdownMaxWidth = 400;

      const menuRect = menuRef.current.getBoundingClientRect();
      const actualHeight = menuRect.height || Math.min(dropdownMaxHeight, (tabs.length + 3) * 44 + 20); // +3 for separator and file option
      const actualWidth = menuRect.width || dropdownMaxWidth;

      const spaceAbove = buttonRect.top;
      const spaceBelow = viewportHeight - buttonRect.bottom;
      const aboveTop = buttonRect.top - actualHeight - 8;
      const belowTop = buttonRect.bottom + 8;
      const aboveFits = aboveTop >= 8;
      const belowFits = belowTop + actualHeight <= viewportHeight - 8;

      let top: number;
      if (aboveFits && belowFits) {
        top = spaceAbove > spaceBelow ? aboveTop : belowTop;
      } else if (aboveFits) {
        top = aboveTop;
      } else if (belowFits) {
        top = belowTop;
      } else {
        top = spaceAbove > spaceBelow ? aboveTop : belowTop;
      }

      if (top < 8) {
        top = 8;
      } else if (top + actualHeight > viewportHeight - 8) {
        top = viewportHeight - actualHeight - 8;
      }

      let left = buttonRect.left;
      if (left + actualWidth > viewportWidth - 16) {
        left = Math.max(0, viewportWidth - actualWidth - 16);
      }
      if (left < 8) {
        left = 8;
      }

      setPosition({ top, left });
    });
    return () => cancelAnimationFrame(frame);
  }, [isOpen, tabs, menuRef]);

  return { isOpen, tabs, isLoading, position, open, close };
}