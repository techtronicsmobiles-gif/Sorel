import { brandName } from '../brand'
import { productCredits, brandCredits } from '../data/imageCredits'

function CreditsList({ title, credits }) {
  return (
    <section className="panel credits-list">
      <h2>{title}</h2>
      <ul>
        {credits.map(({ name, author, source, license, licenseUrl }) => (
          <li key={source}>
            <a className="text-link" href={source}>{name}</a>
            <p>{author}</p>
            {licenseUrl ? <a className="text-link" href={licenseUrl}>{license}</a> : <small>{license}</small>}
          </li>
        ))}
      </ul>
    </section>
  )
}

export default function ImageCredits() {
  return (
    <div className="wrap page">
      <div className="page-head">
        <small>{brandName} · Catalogue</small>
        <h1>Image credits</h1>
        <p>Sources, creators and licences for device images and manufacturer marks. The catalogue uses resized WebP versions. Brand marks belong to their respective owners.</p>
      </div>
      <div className="two-up">
        <CreditsList title="Device images" credits={productCredits} />
        <CreditsList title="Manufacturer marks" credits={brandCredits} />
      </div>
    </div>
  )
}
