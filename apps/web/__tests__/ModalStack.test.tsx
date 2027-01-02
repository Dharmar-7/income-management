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

function DirtyForm({ onClosed }: { onClosed: () => void }) {
  const [open, setOpen] = useState(true);
  const [name, setName] = useState('');
  if (!open) return null;
  return (
    <Modal title="Edit" dirty={!!name} onClose={() => { setOpen(false); onClosed(); }}>
      <input aria-label="Name" value={name} onChange={e => setName(e.target.value)} />
      <button type="button">Save</button>
    </Modal>
  );
}

describe('dirty Modal', () => {
  it('focuses the first field when it opens', () => {
    render(<DirtyForm onClosed={jest.fn()} />);
    expect(screen.getByLabelText('Name')).toHaveFocus();
  });

  it('backdrop, ✕ and Escape ask first; Keep editing keeps the input, Discard closes', () => {
    const closed = jest.fn();
    const { container } = render(<DirtyForm onClosed={closed} />);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Rent' } });

    // Backdrop click
    fireEvent.click(container.querySelector('.fixed')!);
    expect(screen.getByRole('alertdialog', { name: 'Discard changes?' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Name')).toHaveValue('Rent');

    // Escape
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByRole('alertdialog', { name: 'Discard changes?' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));

    // ✕ then Discard
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(closed).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('closes at once when nothing was changed', () => {
    const closed = jest.fn();
    render(<DirtyForm onClosed={closed} />);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(closed).toHaveBeenCalled();
  });
});
