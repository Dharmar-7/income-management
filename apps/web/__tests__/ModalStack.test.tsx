import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { Modal } from '@/components/ui';

function TwoModals() {
  const [outer, setOuter] = useState(true);
  const [inner, setInner] = useState(true);
  return (
    <>
      {outer && <Modal title="Form" onClose={() => setOuter(false)}><p>form body</p></Modal>}
      {inner && <Modal title="Picker" onClose={() => setInner(false)}><p>picker body</p></Modal>}
    </>
  );
}

it('Escape closes only the top modal, then the one below', () => {
  render(<TwoModals />);
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(screen.queryByText('picker body')).not.toBeInTheDocument();
  expect(screen.getByText('form body')).toBeInTheDocument();
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(screen.queryByText('form body')).not.toBeInTheDocument();
});
