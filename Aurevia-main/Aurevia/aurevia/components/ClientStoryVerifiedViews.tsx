import {Eye} from 'lucide-react';

type Props={compact?:boolean};

export default function ClientStoryVerifiedViews({compact=false}:Props){
	return <p className="client-story-verified-views" aria-label="60,000 or more verified views across client testimonials">
		<Eye size={12} aria-hidden="true"/>
		<strong>60K+</strong>
		<span>{compact?'verified views':'verified testimonial views'}</span>
	</p>;
}
