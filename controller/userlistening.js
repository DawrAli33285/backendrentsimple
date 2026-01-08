const Boost = require('../models/boost');
const Listing=require('../models/listing')
const userModel = require('../models/user')

module.exports.getUserListenings = async(req, res) => {
    try {
        let id = req?.user?._id ? req?.user?._id : req.user.id;
        
        let listenings = await Listing.find({status: {$eq: 'active'}})
            .populate('vendor');
        
        const Boost = require('../models/boost');
        const now = new Date();
        
       
        const activeBoosts = await Boost.find({
            status: 'active',
            endDate: { $gt: now },
            isReachComplete: false
        });
        
        const listingBoostsMap = new Map();
        activeBoosts.forEach(boost => {
            const listingId = boost.listing.toString();
            if (!listingBoostsMap.has(listingId)) {
                listingBoostsMap.set(listingId, []);
            }
            listingBoostsMap.get(listingId).push(boost);
        });
        
      
        const cleanupPromises = [];
        for (const listing of listenings) {
            if (listing.visibility.isBoosted && !listingBoostsMap.has(listing._id.toString())) {
                cleanupPromises.push(
                    Listing.findByIdAndUpdate(listing._id, {
                        'visibility.isBoosted': false,
                        'visibility.boostAmount': 0,
                        'visibility.boostEndDate': null,
                        'visibility.est_react': 0
                    })
                );
             
                listing.visibility.isBoosted = false;
                listing.visibility.boostAmount = 0;
                listing.visibility.boostEndDate = null;
                listing.visibility.est_react = 0;
            }
        }
        await Promise.all(cleanupPromises);
        
        let user = await userModel.findById(id);

        const sortedListenings = listenings.sort((a, b) => {
            const aBoosts = listingBoostsMap.get(a._id.toString()) || [];
            const bBoosts = listingBoostsMap.get(b._id.toString()) || [];
           
            const aTotalAmount = aBoosts.reduce((sum, b) => sum + b.amount, 0);
            const bTotalAmount = bBoosts.reduce((sum, b) => sum + b.amount, 0);
            
            const aTotalReachRemaining = aBoosts.reduce((sum, boost) => {
                return sum + Math.max(0, boost.est_reach - boost.currentViews);
            }, 0);
            
            const bTotalReachRemaining = bBoosts.reduce((sum, boost) => {
                return sum + Math.max(0, boost.est_reach - boost.currentViews);
            }, 0);
            
           
            const aPriority = aTotalAmount * (aTotalReachRemaining / Math.max(1, aTotalAmount));
            const bPriority = bTotalAmount * (bTotalReachRemaining / Math.max(1, bTotalAmount));
            
            if (bPriority !== aPriority) {
                return bPriority - aPriority;
            }
            
            return new Date(b.createdAt) - new Date(a.createdAt);
        });

        return res.status(200).json({
            listenings: sortedListenings,
            user
        });
    } catch(e) {
        console.log(e.message);
        return res.status(400).json({
            error: "Error occurred while trying to fetch listenings"
        });
    }
}


module.exports.trackListingView = async(req, res) => {
    try {
        const { listingId } = req.params;
        const now = new Date();
        
        
        await Listing.findByIdAndUpdate(listingId, {
            $inc: { 'engagement.views': 1 }
        });
        
        
        const activeBoosts = await Boost.find({
            listing: listingId,
            status: 'active',
            endDate: { $gt: now },
            isReachComplete: false
        });
        

        let shouldTurnOffBoost = false;
        
        if (activeBoosts.length > 0) {
            let allJustCompleted = true;
            
          
            for (const boost of activeBoosts) {
                boost.currentViews += 1;
                
           
                if (boost.currentViews >= boost.est_reach) {
                    boost.isReachComplete = true;
                    boost.status = 'completed';
                } else {
                    allJustCompleted = false;
                }
                
                await boost.save();
            }
            
           
            shouldTurnOffBoost = allJustCompleted;
        } else {
           
            const listing = await Listing.findById(listingId);
            if (listing && listing.visibility.isBoosted) {
                shouldTurnOffBoost = true;
            }
        }
        
       
        if (shouldTurnOffBoost) {
            await Listing.findByIdAndUpdate(listingId, {
                'visibility.isBoosted': false,
                'visibility.boostAmount': 0,
                'visibility.boostEndDate': null,
                'visibility.est_react': 0
            });
        }
        
        return res.status(200).json({ success: true });
    } catch(e) {
        console.log(e.message);
        return res.status(500).json({ error: "Error incrementing views" });
    }
}
