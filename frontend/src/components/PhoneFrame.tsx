import { useRef, type ReactNode, type WheelEvent } from 'react';
import styles from './PhoneFrame.module.css';

// 화면 틀. 이름은 폰 목업 시절 것이지만 베젤도 가짜 상태바도 없다 — 폰에서는 화면 전체,
// 넓은 화면에서는 가운데 한 단이다. 긴 판정 글을 폰 그림 안에서 스크롤하게 하지 않으려고 벗겼다.
export function PhoneFrame({ children }: { children: ReactNode }) {
  const frame = useRef<HTMLDivElement>(null);

  // 넓은 화면에서 단 바깥에 포인터를 두고 휠을 굴려도 글이 내려가게 한다. 스크롤은 단 안의
  // 페이지가 각자 들고 있어서, 바깥 여백에서는 브라우저가 굴릴 대상을 찾지 못한다.
  function forwardWheel(e: WheelEvent<HTMLDivElement>) {
    if (e.target !== e.currentTarget || !frame.current) return;
    for (const el of frame.current.querySelectorAll<HTMLElement>('*')) {
      if (el.scrollHeight <= el.clientHeight + 1) continue;
      const overflow = getComputedStyle(el).overflowY;
      if (overflow === 'auto' || overflow === 'scroll') {
        el.scrollTop += e.deltaY;
        return;
      }
    }
  }

  return (
    <div className={styles.stage} onWheel={forwardWheel}>
      <div className={styles.frame} ref={frame}>
        <div className={styles.content}>{children}</div>
      </div>
    </div>
  );
}
