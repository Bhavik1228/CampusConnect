import { useSearchParams } from 'react-router-dom';
import { CardLookupPanel } from '../components/CardLookupPanel';

export function CardScanPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') ?? '';
  return <div className="page-stack card-scan-page">
    <header className="page-heading"><div><span className="eyebrow">Verified card scan</span><h1>Card lookup</h1><p>Review the verified card holder and, for student ID cards, mark present for today.</p></div></header>
    <CardLookupPanel initialLookup={token} autoLookup={Boolean(token)} showManual />
  </div>;
}
