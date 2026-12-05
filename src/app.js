const express = require('express')
const app = express()
const port = process.env.PORT || 5000
const cors = require('cors');

// !important! 
// you need to install the following libraries |express|[dotenv > if required]
// or run this command >> npm i express dotenv 

app.use(cors(), (req , res)=>{

})


app.listen(port , ()=> console.log('> Server is up and running on port : ' + port))